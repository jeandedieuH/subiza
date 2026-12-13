import Combine
import Foundation

// Headless conversation controller — the framework-agnostic chat state
// machine (PROTOCOL.md §6), Swift port.
//
// Owns everything a chat UI would otherwise hand-roll: initial REST load,
// realtime merge with dedupe and seq ordering, optimistic sends with failure
// marking, typing-indicator state with safety expiry, outbound typing
// throttling (3s idle), read receipts in both directions, and the polling
// fallback when the socket is disconnected.
//
// Concurrency design: the controller is @MainActor — all state mutations are
// serialized on the main actor, which makes it directly bindable in SwiftUI
// (@Published) and removes every lock the Kotlin port needed. Network awaits
// still hop off the main actor inside the transport.

private let typingIdleMs: UInt64 = 3_000
private let typingActorExpiryMs: UInt64 = 7_000

/// A wire message plus client-local delivery state for optimistic sends.
public struct SubizaControllerMessage: Equatable, Sendable {
    public let message: SubizaMessage
    /// Present only on local echoes not yet confirmed by the server: 'pending' | 'failed'.
    public let localState: String?
    /// Stable local id for pending/failed echoes (never collides with server ids).
    public let localId: String?

    public init(message: SubizaMessage, localState: String? = nil, localId: String? = nil) {
        self.message = message
        self.localState = localState
        self.localId = localId
    }

    public var id: String { message.id }
    public var conversationId: String { message.conversationId }
    public var seqNum: Int64 { message.seqNum }
    public var actorType: SubizaActorType { message.actorType }
    public var actorName: String? { message.actorName }
    public var bodyMarkdown: String { message.bodyMarkdown }
    public var attachments: [SubizaAttachment] { message.attachments }
    public var deliveryStatus: SubizaDeliveryStatus? { message.deliveryStatus }
    public var readAt: String? { message.readAt }
    public var createdAt: String { message.createdAt }

    func with(localState: String?) -> SubizaControllerMessage {
        SubizaControllerMessage(message: message, localState: localState, localId: localId)
    }

    func with(message: SubizaMessage) -> SubizaControllerMessage {
        SubizaControllerMessage(message: message, localState: localState, localId: localId)
    }
}

/// Immutable snapshot of the conversation state machine (PROTOCOL.md §6.1).
public struct SubizaConversationState: Equatable, Sendable {
    public var conversationId: String? = nil
    public var messages: [SubizaControllerMessage] = []
    /// idle → loading → ready; error when the initial load or refresh failed.
    public var status: String = "idle"
    public var error: String? = nil
    public var sending: Bool = false
    /// Agents currently typing, snapshot semantics with client-side safety expiry.
    public var typingActors: [SubizaTypingActor] = []
    /// Whether the realtime socket is connected; polling fallback covers gaps.
    public var connected: Bool = false
    public var supportOnline: Bool = false

    public init() {}
}

/// Union-by-id merge, never replacement (PROTOCOL.md §6.3). Swift does not
/// guarantee sort stability in its documentation, so insertion order is
/// restored through an explicit index tie-break — the same guarantee the TS
/// implementation relies on.
func mergeMessages(
    existing: [SubizaControllerMessage],
    incoming: [SubizaMessage]
) -> [SubizaControllerMessage] {
    if incoming.isEmpty { return existing }
    var indexById: [String: Int] = [:]
    for (idx, item) in existing.enumerated() {
        indexById[item.id] = idx
    }
    var next = existing
    var changed = false
    var added = false
    for message in incoming {
        if let existingIdx = indexById[message.id] {
            let current = next[existingIdx]
            if current.localState == nil &&
                (current.message.deliveryStatus != message.deliveryStatus ||
                    current.message.deliveredAt != message.deliveredAt ||
                    current.message.readAt != message.readAt) {
                next[existingIdx] = SubizaControllerMessage(message: message)
                changed = true
            }
        } else {
            indexById[message.id] = next.count
            next.append(SubizaControllerMessage(message: message))
            changed = true
            added = true
        }
    }
    if !changed { return existing }
    if !added { return next }
    // Local echoes sort after confirmed messages; equal keys keep insertion order.
    return next.enumerated()
        .sorted { lhs, rhs in
            let a = lhs.element, b = rhs.element
            let rankA = a.localState != nil ? 1 : 0
            let rankB = b.localState != nil ? 1 : 0
            if rankA != rankB { return rankA < rankB }
            if a.seqNum != b.seqNum { return a.seqNum < b.seqNum }
            return lhs.offset < rhs.offset
        }
        .map { $0.element }
}

/// The headless conversation controller. Create through `SubizaSession.conversation(...)`.
@MainActor
public final class SubizaConversationController: ObservableObject {
    /// State as a published property — bind in SwiftUI, subscribe via Combine anywhere else.
    @Published public private(set) var state = SubizaConversationState()

    private let session: SubizaSession
    private let followSession: Bool
    private let pinnedNull: Bool
    private let pollIntervalMs: Int64

    private var destroyed = false
    private var typingIdleTask: Task<Void, Never>?
    private var typingExpiryTask: Task<Void, Never>?
    private var pollTask: Task<Void, Never>?
    private var isTypingSent = false
    private var lastReadSeqSent: Int64 = 0
    private var localCounter: Int64 = 0

    /// Original send inputs are kept per echo so retries reproduce attachments exactly.
    private var pendingInputs: [String: (bodyMarkdown: String, attachmentIds: [String]?, replyToEventId: String?)] = [:]

    // Sends are serialized through a task chain (PROTOCOL.md §6.4.2): before
    // the first conversation exists, two concurrent sends would otherwise both
    // POST without a conversationId and create two conversations.
    private var sendChain: Task<Void, Never> = Task {}

    private var realtimeListenerId: UUID?

    init(
        session: SubizaSession,
        initialConversationId: String?,
        followSession: Bool,
        seedMessages: [SubizaMessage]?,
        pollIntervalMs: Int64
    ) {
        self.session = session
        self.followSession = followSession
        self.pinnedNull = !followSession && initialConversationId == nil
        self.pollIntervalMs = pollIntervalMs

        let realtime = session.realtime()
        let infoAtCreation = followSession ? session.info : nil
        let initialSeed = seedMessages ?? (infoAtCreation?.conversationId != nil ? infoAtCreation?.messages : nil)
        var initial = SubizaConversationState()
        initial.conversationId = followSession ? infoAtCreation?.conversationId ?? nil : initialConversationId
        if let initialSeed {
            initial.messages = mergeMessages(existing: [], incoming: initialSeed)
        }
        initial.connected = realtime.connected
        initial.supportOnline = session.info?.supportOnline ?? false
        state = initial

        realtime.start()
        realtimeListenerId = realtime.addListener { [weak self] event in
            Task { @MainActor [weak self] in
                self?.handleRealtimeEvent(event)
            }
        }

        if followSession && infoAtCreation == nil {
            // Created before connect() finished: wait for the session, then bind
            // its conversation and seed atomically (PROTOCOL.md §6.2).
            patch { $0.status = "loading" }
            Task { [weak self] in
                guard let self else { return }
                do {
                    let info = try await session.connect()
                    if self.destroyed { return }
                    if let info {
                        self.patch {
                            $0.conversationId = info.conversationId
                            // Union, not replacement: live frames may already
                            // have delivered messages while the bind was in flight.
                            if info.conversationId != nil {
                                $0.messages = mergeMessages(existing: $0.messages, incoming: info.messages)
                            }
                            $0.supportOnline = info.supportOnline
                        }
                    }
                    self.initializeLoaded()
                } catch {
                    if !self.destroyed {
                        self.patch {
                            $0.status = "error"
                            $0.error = error.localizedDescription
                        }
                    }
                }
            }
        } else {
            initializeLoaded()
        }
        syncPolling()
        session.trackController(self)
    }

    private func patch(_ transform: (inout SubizaConversationState) -> Void) {
        transform(&state)
        syncPolling()
    }

    /// Force a REST refresh of the message list.
    public func refresh() async {
        guard let conversationId = state.conversationId, !destroyed else { return }
        do {
            let result = try await session.listMessages(conversationId: conversationId)
            if destroyed { return }
            if let maxSeq = result.map(\.seqNum).max(), maxSeq > 0 {
                session.realtime().advanceLastSeq(maxSeq)
            }
            patch {
                $0.messages = mergeMessages(existing: $0.messages, incoming: result)
                $0.status = "ready"
                $0.error = nil
            }
        } catch {
            if destroyed { return }
            patch {
                if $0.status == "idle" || $0.status == "loading" { $0.status = "error" }
                $0.error = error.localizedDescription
            }
        }
    }

    private func handleAgentRead(seqNum: Int64, readAt: String) {
        patch { state in
            state.messages = state.messages.map { item in
                guard item.actorType == .contact, item.localState == nil, item.seqNum <= seqNum else { return item }
                var message = item.message
                message = SubizaMessage(
                    id: message.id,
                    conversationId: message.conversationId,
                    seqNum: message.seqNum,
                    actorType: message.actorType,
                    actorName: message.actorName,
                    eventType: message.eventType,
                    bodyMarkdown: message.bodyMarkdown,
                    attachments: message.attachments,
                    replyToEventId: message.replyToEventId,
                    deliveryStatus: .read,
                    deliveredAt: message.deliveredAt,
                    readAt: readAt,
                    createdAt: message.createdAt
                )
                return item.with(message: message)
            }
        }
    }

    private func clearTypingActors() {
        typingExpiryTask?.cancel()
        typingExpiryTask = nil
        if !state.typingActors.isEmpty {
            patch { $0.typingActors = [] }
        }
    }

    // Live frames drive every incremental state transition; REST is only for
    // initial load and gap recovery.
    private func handleRealtimeEvent(_ event: SubizaRealtimeEvent) {
        if destroyed { return }
        let conversationId = state.conversationId
        switch event {
        case .connection(let connected):
            patch { $0.connected = connected }
        case .messageCreated(let message):
            if let conversationId {
                if message.conversationId != conversationId { return }
            } else if pinnedNull {
                return
            }
            patch {
                $0.messages = mergeMessages(existing: $0.messages, incoming: [message])
                if $0.conversationId == nil { $0.conversationId = message.conversationId }
            }
            // An agent message means they stopped typing; contact messages don't echo.
            if message.actorType == .agent || message.actorType == .aiAgent {
                clearTypingActors()
            }
        case .syncBatch(let events, _):
            if pinnedNull && conversationId == nil { return }
            let scoped = conversationId != nil ? events.filter { $0.conversationId == conversationId } : events
            if scoped.isEmpty { return }
            patch { $0.messages = mergeMessages(existing: $0.messages, incoming: scoped) }
        case .syncRequired:
            Task { await self.refresh() }
        case .typing(let frameConversationId, let typers):
            if let conversationId {
                if frameConversationId != conversationId { return }
            } else if pinnedNull {
                return
            }
            let agents = typers.filter { $0.actorType == "agent" }
            patch { $0.typingActors = agents }
            // Server-side typing TTL is ~6s; the safety timer covers lost frames.
            typingExpiryTask?.cancel()
            typingExpiryTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: typingActorExpiryMs * 1_000_000)
                guard !Task.isCancelled else { return }
                self?.expireTypingActors()
            }
        case .messageRead(let frameConversationId, let seqNum, let readerType, let readAt):
            guard readerType == "agent" else { return }
            if let conversationId {
                if frameConversationId != conversationId { return }
            } else if pinnedNull {
                return
            }
            handleAgentRead(seqNum: seqNum, readAt: readAt)
        case .supportPresence(let online, _):
            patch { $0.supportOnline = online }
            if !online { clearTypingActors() }
        case .error:
            break
        }
    }

    private func expireTypingActors() {
        guard !destroyed else { return }
        patch { $0.typingActors = [] }
    }

    // Polling fallback: active only while the socket reports disconnected (§6.6).
    private func syncPolling() {
        let shouldPoll = !state.connected && state.conversationId != nil && !destroyed
        if shouldPoll, pollTask == nil {
            pollTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: UInt64(self?.pollIntervalMs ?? 5_000) * 1_000_000)
                    guard !Task.isCancelled else { return }
                    guard let self else { return }
                    await self.refresh()
                }
            }
        } else if !shouldPoll {
            pollTask?.cancel()
            pollTask = nil
        }
    }

    // Initial load: seeds skip the fetch; without a conversation there is nothing to load.
    private func initializeLoaded() {
        if !state.messages.isEmpty {
            patch {
                $0.status = "ready"
                $0.error = nil
            }
        } else if state.conversationId != nil {
            patch { $0.status = "loading" }
            Task { await self.refresh() }
        } else {
            patch { $0.status = "ready" }
        }
    }

    private func performSend(localId: String) async {
        guard let input = pendingInputs[localId] else {
            let stillPending = state.messages.contains { $0.localState == "pending" }
            if state.sending != stillPending {
                patch { $0.sending = stillPending }
            }
            return
        }
        do {
            let result = try await session.sendMessage(
                conversationId: state.conversationId,
                bodyMarkdown: input.bodyMarkdown,
                attachmentIds: input.attachmentIds,
                replyToEventId: input.replyToEventId
            )
            if destroyed { return }
            // Replace the local echo with the server-confirmed message.
            pendingInputs.removeValue(forKey: localId)
            patch {
                let withoutEcho = $0.messages.filter { $0.localId != localId }
                let nextMessages = mergeMessages(existing: withoutEcho, incoming: [result.message])
                $0.messages = nextMessages
                $0.conversationId = result.conversationId
                $0.sending = nextMessages.contains { $0.localState == "pending" }
            }
        } catch {
            if destroyed { return }
            patch {
                let nextMessages = $0.messages.map { message in
                    message.localId == localId ? message.with(localState: "failed") : message
                }
                $0.messages = nextMessages
                $0.sending = nextMessages.contains { $0.localState == "pending" }
                $0.error = error.localizedDescription
            }
        }
    }

    /// Optimistically appends the message, then confirms or marks it failed.
    public func send(
        bodyMarkdown: String,
        attachmentIds: [String]? = nil,
        replyToEventId: String? = nil
    ) async {
        if destroyed { return }
        let trimmed = bodyMarkdown.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty && (attachmentIds?.isEmpty ?? true) { return }
        localCounter += 1
        let localId = "local-\(Int64(Date().timeIntervalSince1970 * 1000))-\(localCounter)"
        let echo = SubizaControllerMessage(
            message: SubizaMessage(
                id: localId,
                conversationId: state.conversationId ?? "",
                // Local echoes sort after confirmed messages regardless of seq —
                // a stable huge seq keeps insertion order stable.
                seqNum: Int64.max / 2,
                actorType: .contact,
                actorName: nil,
                eventType: "message",
                bodyMarkdown: trimmed.isEmpty ? "(attachment)" : trimmed,
                attachments: [],
                replyToEventId: nil,
                deliveryStatus: nil,
                deliveredAt: nil,
                readAt: nil,
                createdAt: iso8601Now()
            ),
            localState: "pending",
            localId: localId
        )
        patch {
            $0.messages.append(echo)
            $0.sending = true
            $0.error = nil
        }
        pendingInputs[localId] = (
            bodyMarkdown: trimmed,
            attachmentIds: attachmentIds,
            replyToEventId: replyToEventId
        )
        // A completed send implies the user stopped typing.
        setTyping(false)
        let previous = sendChain
        let nextTask = Task { [weak self] in
            await previous.value
            guard let self else { return }
            await self.performSend(localId: localId)
        }
        sendChain = nextTask
        await nextTask.value
    }

    /// Remove a failed local echo, e.g. when the user discards it.
    public func discardLocal(_ localId: String) {
        pendingInputs.removeValue(forKey: localId)
        patch {
            let nextMessages = $0.messages.filter { $0.localId != localId }
            $0.messages = nextMessages
            $0.sending = nextMessages.contains { $0.localState == "pending" }
        }
    }

    /// Re-sends a failed local echo.
    public func retryLocal(_ localId: String) async {
        guard state.messages.contains(where: { $0.localId == localId && $0.localState == "failed" }) else { return }
        patch {
            $0.messages = $0.messages.map { message in
                message.localId == localId ? message.with(localState: "pending") : message
            }
            $0.sending = true
            $0.error = nil
        }
        let previous = sendChain
        let nextTask = Task { [weak self] in
            await previous.value
            guard let self else { return }
            await self.performSend(localId: localId)
        }
        sendChain = nextTask
        await nextTask.value
    }

    /// Typing notification with protocol-correct timing baked in (§6.5): calling
    /// with `true` sends immediately (edge-triggered) and arms a 3s idle timer
    /// that sends `false`.
    public func setTyping(_ isTyping: Bool) {
        guard let conversationId = state.conversationId, !destroyed else { return }
        typingIdleTask?.cancel()
        typingIdleTask = nil
        if isTyping {
            if !isTypingSent {
                isTypingSent = true
                session.realtime().sendTyping(conversationId: conversationId, isTyping: true)
            }
            // Reference behavior: silence for 3s means "stopped typing".
            typingIdleTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: typingIdleMs * 1_000_000)
                guard !Task.isCancelled else { return }
                self?.sendTypingStopped(conversationId: conversationId)
            }
        } else if isTypingSent {
            isTypingSent = false
            session.realtime().sendTyping(conversationId: conversationId, isTyping: false)
        }
    }

    private func sendTypingStopped(conversationId: String) {
        guard !destroyed else { return }
        isTypingSent = false
        session.realtime().sendTyping(conversationId: conversationId, isTyping: false)
    }

    /// Sends a read receipt for the newest support message if one is due (§6.7).
    /// UIs call this when the conversation becomes visible and when new support
    /// messages arrive while visible. Deduped internally.
    public func markRead() {
        guard let conversationId = state.conversationId, !destroyed else { return }
        // Read position is defined by the newest support-authored message.
        let maxSupportSeq = state.messages
            .filter { $0.localState == nil && $0.actorType != .contact }
            .map { $0.seqNum }
            .max() ?? 0
        if maxSupportSeq <= 0 || maxSupportSeq <= lastReadSeqSent { return }
        if session.realtime().sendReadReceipt(conversationId: conversationId, seqNum: maxSupportSeq) {
            lastReadSeqSent = maxSupportSeq
        }
    }

    /// Tears the controller down. Never throws (§6.9).
    public func destroy() {
        if destroyed { return }
        destroyed = true
        typingIdleTask?.cancel()
        typingExpiryTask?.cancel()
        pollTask?.cancel()
        sendChain.cancel()
        if let realtimeListenerId {
            session.realtime().removeListener(realtimeListenerId)
        }
        realtimeListenerId = nil
        session.untrackController(self)
    }
}

/// ISO-8601 timestamp matching the wire format — used only for local echoes,
/// whose timestamps never reach the server.
private func iso8601Now() -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter.string(from: Date())
}
