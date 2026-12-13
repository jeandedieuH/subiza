import Foundation
import os

// Realtime lane (PROTOCOL.md §5): one WebSocket to `/ws/widget`, carrying
// sequence-cursor sync, app-level ping keepalive, and jittered backoff
// reconnects. Token freshness is re-validated on every reconnect attempt
// through the injected `getToken` closure. Consumers only ever subscribe —
// the connection lifecycle manages itself.
//
// Locking uses `OSAllocatedUnfairLock` (available at exactly this package's
// iOS 16/macOS 13 floor): unlike NSLock its scoped `withLock` is async-safe —
// and every critical section here is fully synchronous, which is the only
// correct shape for websocket lifecycle state.

/// Typed events of the realtime lane — the Swift mirror of the sealed
/// interface in the Kotlin port / the union type in the TS reference.
public enum SubizaRealtimeEvent: Sendable {
    /// Connectedness flipped. Read `connection.connected` for the present value.
    case connection(connected: Bool)
    /// A live `timeline.event.created` frame.
    case messageCreated(SubizaMessage)
    /// Server-pushed catch-up batch after a sync.
    case syncBatch(events: [SubizaMessage], lastSeq: Int64)
    /// The server demands a full REST refresh (gap or server-side reset).
    case syncRequired(reason: String)
    /// Typing roster changed for a conversation.
    case typing(conversationId: String, typers: [SubizaTypingActor])
    /// A reader marked the conversation read up to a sequence number.
    case messageRead(conversationId: String, seqNum: Int64, readerType: String, readAt: String)
    /// Support availability changed.
    case supportPresence(online: Bool, onlineAgents: Int)
    /// Server-side error frame.
    case error(message: String)
}

/// Thread-safe fan-out: the TS/Dart/Kotlin ports all expose broadcast
/// semantics (every subscriber sees every event), so the Swift port fans out
/// explicitly — AsyncStream alone would hand each event to only one consumer.
final class SubizaEventBroadcast: @unchecked Sendable {
    private let lock = OSAllocatedUnfairLock<[UUID: (SubizaRealtimeEvent) -> Void]>(initialState: [:])

    func add(_ listener: @escaping (SubizaRealtimeEvent) -> Void) -> UUID {
        let id = UUID()
        lock.withLock { $0[id] = listener }
        return id
    }

    func remove(_ id: UUID) {
        lock.withLock { _ = $0.removeValue(forKey: id) }
    }

    func emit(_ event: SubizaRealtimeEvent) {
        let snapshot = lock.withLock { Array($0.values) }
        for listener in snapshot {
            listener(event)
        }
    }
}

/// Builds the ws(s) URL for the widget socket (PROTOCOL.md §5.1).
internal func buildWidgetWsUrl(apiUrl: String, token: String) -> String {
    var base = apiUrl.trimmingCharacters(in: .whitespaces)
    while base.hasSuffix("/") { base.removeLast() }
    if base.lowercased().hasPrefix("http") {
        base = "ws" + base.dropFirst(4)
    }
    let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
    let encoded = token.addingPercentEncoding(withAllowedCharacters: allowed) ?? token
    return "\(base)/ws/widget?token=\(encoded)"
}

/// The realtime connection handle. Events fan out to every subscriber; the
/// socket connects lazily when `start()` is called (the session calls it on
/// the first subscriber). End with `close()` — permanent, never throws.
public final class SubizaRealtimeConnection: @unchecked Sendable {
    /// Mutable lifecycle state, grouped so the lock's protected surface is explicit.
    private struct MutableState {
        var task: URLSessionWebSocketTask?
        var receiveTask: Task<Void, Never>?
        var pingTask: Task<Void, Never>?
        var reconnectTask: Task<Void, Never>?
        var closed = false
        var attempt = 0
        var generation = 0
        var started = false
        var connected = false
        var lastSeq: Int64
    }

    private let apiUrl: String
    private let urlSession: URLSession
    private let getToken: () async throws -> String
    private let onAuthFailure: (() -> Void)?

    // Timing is injectable for tests; production uses protocol defaults.
    private let pingIntervalMs: Int64
    private let maxBackoffMs: Int64
    private let baseBackoffMs: Int64

    private let broadcast = SubizaEventBroadcast()

    private let lock: OSAllocatedUnfairLock<MutableState>

    /// True while the socket handshake has completed and no close has been seen.
    public var connected: Bool {
        lock.withLock { $0.connected }
    }

    /// Current sync cursor; advances as live frames arrive.
    public var lastSeq: Int64 {
        lock.withLock { $0.lastSeq }
    }

    init(
        apiUrl: String,
        urlSession: URLSession,
        getToken: @escaping () async throws -> String,
        initialLastSeq: Int64 = 0,
        onAuthFailure: (() -> Void)? = nil,
        pingIntervalMs: Int64 = 25_000,
        maxBackoffMs: Int64 = 15_000,
        baseBackoffMs: Int64 = 500
    ) {
        self.apiUrl = apiUrl
        self.urlSession = urlSession
        self.getToken = getToken
        self.onAuthFailure = onAuthFailure
        self.pingIntervalMs = pingIntervalMs
        self.maxBackoffMs = maxBackoffMs
        self.baseBackoffMs = baseBackoffMs
        self.lock = OSAllocatedUnfairLock(initialState: MutableState(lastSeq: initialLastSeq))
    }

    /// Subscribes a listener closure; remove it with the returned id.
    @discardableResult
    public func addListener(_ listener: @escaping (SubizaRealtimeEvent) -> Void) -> UUID {
        let id = broadcast.add(listener)
        start()
        return id
    }

    public func removeListener(_ id: UUID) {
        broadcast.remove(id)
    }

    /// One AsyncStream per access — each consumer gets every event.
    public var events: AsyncStream<SubizaRealtimeEvent> {
        let broadcast = self.broadcast
        start()
        return AsyncStream { continuation in
            let id = broadcast.add { event in continuation.yield(event) }
            continuation.onTermination = { [weak broadcast] _ in broadcast?.remove(id) }
        }
    }

    /// Advances the sync cursor (e.g. after init or REST refresh) without regressing it.
    public func advanceLastSeq(_ seq: Int64) {
        lock.withLock { state in
            if seq > state.lastSeq { state.lastSeq = seq }
        }
    }

    /// Connect lazily on first subscription; idempotent.
    public func start() {
        let generation: Int? = lock.withLock { state in
            if state.started { return nil }
            state.started = true
            state.generation += 1
            return state.generation
        }
        guard let generation else { return }
        Task { [weak self] in await self?.connect(generation: generation) }
    }

    private func emit(_ event: SubizaRealtimeEvent) {
        broadcast.emit(event)
    }

    private func setConnected(_ value: Bool) {
        let changed = lock.withLock { state -> Bool in
            guard state.connected != value else { return false }
            state.connected = value
            return true
        }
        if changed {
            emit(.connection(connected: value))
        }
    }

    private func scheduleReconnect(generation gen: Int) {
        let delayMs: Int64? = lock.withLock { state in
            guard !state.closed, state.generation == gen, state.reconnectTask == nil else { return nil }
            let exponential = baseBackoffMs * (Int64(1) << min(state.attempt, 20))
            let jitter = Int64.random(in: 0..<400)
            state.attempt += 1
            return min(maxBackoffMs, exponential) + jitter
        }
        guard let delayMs else { return }
        let task = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
            guard let self else { return }
            let stillValid = self.lock.withLock { state -> Bool in
                state.reconnectTask = nil
                return !state.closed && state.generation == gen
            }
            guard stillValid else { return }
            await self.connect(generation: gen)
        }
        let cancelled = lock.withLock { state -> Bool in
            guard !state.closed, state.generation == gen else { return true }
            state.reconnectTask = task
            return false
        }
        if cancelled { task.cancel() }
    }

    private func connect(generation gen: Int) async {
        let isClosed = lock.withLock { $0.closed }
        if isClosed { return }

        let token: String
        do {
            token = try await getToken()
        } catch {
            // Token renewal itself failed (offline/expired provider) — back off and retry.
            scheduleReconnect(generation: gen)
            return
        }

        let stillValid = lock.withLock { !($0.closed) && $0.generation == gen }
        guard stillValid else { return }

        guard let url = URL(string: buildWidgetWsUrl(apiUrl: apiUrl, token: token)) else {
            scheduleReconnect(generation: gen)
            return
        }
        let newTask = urlSession.webSocketTask(with: url)

        lock.withLock { $0.task = newTask }

        newTask.resume()

        // URLSessionWebSocketTask has no onOpen callback — but a protocol ping's
        // pong can only arrive after the upgrade handshake completes, making it
        // a reliable open-confirmation probe. Refused upgrades surface as a
        // failure before any pong, so spurious connected blips are impossible.
        newTask.sendPing { [weak self] error in
            guard let self else { return }
            let valid = self.lock.withLock { state in
                !state.closed && state.generation == gen && state.task === newTask
            }
            guard valid else { return }
            if error == nil {
                self.lock.withLock { $0.attempt = 0 }
                self.setConnected(true)
                self.sendSync()
                self.startPingLoop()
            }
        }

        let receive = Task { [weak self] in
            guard let self else { return }
            await self.receiveLoop(task: newTask, generation: gen)
        }
        let cancelled = lock.withLock { state -> Bool in
            guard !state.closed, state.generation == gen, state.task === newTask else { return true }
            state.receiveTask = receive
            return false
        }
        if cancelled { receive.cancel() }
    }

    private func receiveLoop(task wsTask: URLSessionWebSocketTask, generation gen: Int) async {
        while true {
            let valid = lock.withLock { state in
                !state.closed && state.generation == gen && state.task === wsTask
            }
            guard valid else { return }

            do {
                let message = try await wsTask.receive()
                if case .string(let text) = message {
                    handleFrame(text)
                }
                // Binary frames carry no meaning in this protocol — ignored.
            } catch {
                handleSocketEnd(ended: wsTask, generation: gen)
                return
            }
        }
    }

    private func handleSocketEnd(ended wsTask: URLSessionWebSocketTask, generation gen: Int) {
        let result: (closeCode: Int, ping: Task<Void, Never>?)? = lock.withLock { state in
            guard !state.closed, state.generation == gen, state.task === wsTask else { return nil }
            state.task = nil
            let ping = state.pingTask
            state.pingTask = nil
            return (wsTask.closeCode.rawValue, ping)
        }
        guard let result else { return }

        result.ping?.cancel()
        setConnected(false)

        let httpStatus = (wsTask.response as? HTTPURLResponse)?.statusCode
        if result.closeCode == 1008 || httpStatus == 401 {
            // Token rejected — force the session layer to mint a fresh one
            // before the next attempt rather than retrying the dead token forever.
            onAuthFailure?()
        }
        scheduleReconnect(generation: gen)
    }

    private func sendJson(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let text = String(data: data, encoding: .utf8) else { return }
        sendText(text)
    }

    private func sendSync() {
        let seq = lock.withLock { $0.lastSeq }
        sendJson(["type": "sync", "lastSeq": seq])
    }

    private func startPingLoop() {
        let newPing = Task { [weak self] in
            guard let self else { return }
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: UInt64(self.pingIntervalMs) * 1_000_000)
                if Task.isCancelled { return }
                self.sendJson(["type": "ping"])
            }
        }
        let previous = lock.withLock { state -> Task<Void, Never>? in
            let prev = state.pingTask
            if state.closed {
                return prev
            }
            state.pingTask = newPing
            return prev
        }
        previous?.cancel()
        if lock.withLock({ $0.closed }) {
            newPing.cancel()
        }
    }

    private func sendText(_ text: String) {
        let wsTask = lock.withLock { $0.task }
        wsTask?.send(.string(text)) { _ in
            // Send failures are surfaced by the receive loop moments later;
            // nothing useful to do here.
        }
    }

    private func handleFrame(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let decoded = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
        switch optString(decoded, "type") {
        case "timeline.event.created":
            guard let messageJson = jsonObject(decoded["message"]) else { return }
            let message = SubizaMessage.from(json: messageJson)
            lock.withLock { state in
                if message.seqNum > state.lastSeq { state.lastSeq = message.seqNum }
            }
            emit(.messageCreated(message))
        case "sync.batch":
            let events = parseMessageArray(decoded["events"])
            let batchLastSeq = lock.withLock { state -> Int64 in
                let seq = optInt64(decoded, "lastSeq", default: state.lastSeq)
                if seq > state.lastSeq { state.lastSeq = seq }
                return seq
            }
            emit(.syncBatch(events: events, lastSeq: batchLastSeq))
        case "sync.required":
            emit(.syncRequired(reason: optString(decoded, "reason")))
        case "presence.typing":
            let typers = (jsonArray(decoded["typers"]) ?? []).compactMap(jsonObject).map(SubizaTypingActor.from)
            emit(.typing(conversationId: optString(decoded, "conversationId"), typers: typers))
        case "message.read":
            emit(.messageRead(
                conversationId: optString(decoded, "conversationId"),
                seqNum: optInt64(decoded, "seqNum"),
                readerType: optString(decoded, "readerType") == "contact" ? "contact" : "agent",
                readAt: optString(decoded, "readAt")
            ))
        case "presence.support":
            emit(.supportPresence(
                online: optBool(decoded, "online"),
                onlineAgents: Int(optInt64(decoded, "onlineAgents"))
            ))
        case "error":
            emit(.error(message: optString(decoded, "message", default: "Realtime error")))
        default:
            // pong and unknown frames carry no consumer value.
            break
        }
    }

    /// Typing notification frame (PROTOCOL.md §5.2).
    public func sendTyping(conversationId: String, isTyping: Bool) {
        sendJson(["type": "presence.typing", "conversationId": conversationId, "isTyping": isTyping])
    }

    /// Read receipt frame (PROTOCOL.md §5.2).
    @discardableResult
    public func sendReadReceipt(conversationId: String, seqNum: Int64) -> Bool {
        let isOpen = lock.withLock { $0.connected && $0.task != nil }
        guard isOpen else { return false }
        sendJson(["type": "message.read", "conversationId": conversationId, "seqNum": seqNum])
        return true
    }

    /// Permanently closes the connection; no further reconnects. Never throws.
    public func close() {
        let (wsTask, ping, reconnect, receive) = lock.withLock { state -> (
            URLSessionWebSocketTask?,
            Task<Void, Never>?,
            Task<Void, Never>?,
            Task<Void, Never>?
        ) in
            state.closed = true
            state.generation += 1
            let current = state.task
            state.task = nil
            let p = state.pingTask
            state.pingTask = nil
            let r = state.reconnectTask
            state.reconnectTask = nil
            let rx = state.receiveTask
            state.receiveTask = nil
            return (current, p, r, rx)
        }

        ping?.cancel()
        reconnect?.cancel()
        receive?.cancel()
        wsTask?.cancel(with: .normalClosure, reason: nil)
        setConnected(false)
    }
}
