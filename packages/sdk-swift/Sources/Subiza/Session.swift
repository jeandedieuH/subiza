import Foundation
import os

// Stateful end-user session — the single public entry point of the client
// lane (PROTOCOL.md §2, §4).
//
// Owns everything consumers would otherwise reimplement badly:
// - token acquisition (self-service `/init` or externally-minted `tokenProvider`)
// - visitor continuity through a pluggable storage adapter (anonymousToken)
// - proactive renewal scheduled from the token's embedded `exp` at ~90% of TTL
// - a single renew-and-retry backstop when a request unexpectedly 401s
// - the realtime connection and conversation controllers hanging off it
//
// Locking uses `OSAllocatedUnfairLock` (available at exactly this package's
// iOS 16/macOS 13 floor): unlike NSLock its scoped `withLock` is async-safe —
// every critical section here is fully synchronous, with network work always
// happening outside the lock.

/// Result of sending a message (PROTOCOL.md §4.4).
public struct SubizaSendMessageResult: Sendable {
    public let conversationId: String
    public let message: SubizaMessage

    public init(conversationId: String, message: SubizaMessage) {
        self.conversationId = conversationId
        self.message = message
    }
}

/// Errors raised by session lifecycle misuse (destroyed sessions, empty providers).
public enum SubizaSessionError: Error, LocalizedError, Equatable {
    case destroyed
    case noActiveToken
    case emptyTokenProvider
    case missingMessageInResponse

    public var errorDescription: String? {
        switch self {
        case .destroyed: return "Subiza session has been destroyed"
        case .noActiveToken: return "Subiza session has no active token"
        case .emptyTokenProvider: return "Subiza tokenProvider returned an empty token"
        case .missingMessageInResponse: return "Subiza send response missing message"
        }
    }
}

// Renewal scheduling: renew at ~90% of remaining TTL, minimum 60s margin so
// clock skew and renewal latency never cut it close (PROTOCOL.md §2.4.1).
internal func renewalDelayMs(token: String, nowMs: Int64 = Int64(Date().timeIntervalSince1970 * 1000)) -> Int64? {
    guard let claims = decodeSubizaToken(token) else { return nil }
    let remainingMs = claims.exp * 1000 - nowMs
    if remainingMs <= 0 { return 0 }
    let margin = max(60_000, Int64(Double(remainingMs) * 0.1))
    return min(max(remainingMs - margin, 0), 7 * 24 * 3600 * 1000)
}

// Renewal failures retry forever with capped exponential backoff (PROTOCOL.md §2.4.2).
internal func renewalRetryDelayMs(attempt: Int) -> Int64 {
    let shift = min(max(attempt, 0), 20)
    return min(5_000 * (Int64(1) << shift), 5 * 60 * 1000)
}

/// The end-user session. Create with `selfService(...)` or `externalToken(...)`,
/// then either `connect()` explicitly or let the first authed call connect lazily.
public final class SubizaSession: @unchecked Sendable {
    /// Mutable lifecycle state, grouped so the lock's protected surface is explicit.
    private struct MutableState {
        var currentToken: String?
        var info: SubizaSessionInfo?
        var connectTask: Task<SubizaSessionInfo?, Error>?
        var renewalTask: Task<Void, Never>?
        var renewalInFlight: Task<Void, Error>?
        var destroyed = false
        var realtimeInstance: SubizaRealtimeConnection?
        var controllers: [ObjectIdentifier: SubizaConversationController] = [:]
    }

    public let apiUrl: String

    private let storage: SubizaStorageAdapter
    private let urlSession: URLSession
    private let ownsUrlSession: Bool
    private let transport: SubizaTransport

    private var workspaceId: String?
    private var identity: SubizaIdentity?
    private var tokenProvider: (() async throws -> String)?
    private var storageKey: String?

    private let lock = OSAllocatedUnfairLock(initialState: MutableState())

    /// Init payload after connect in self-service mode; nil in external-token mode.
    public var info: SubizaSessionInfo? {
        lock.withLock { $0.info }
    }

    var isSelfService: Bool { workspaceId != nil }

    private init(apiUrl: String, storage: SubizaStorageAdapter, urlSession: URLSession?, ownsUrlSession: Bool) {
        self.apiUrl = apiUrl
        self.storage = storage
        let resolved = urlSession ?? URLSession(configuration: .default)
        self.urlSession = resolved
        self.ownsUrlSession = ownsUrlSession
        self.transport = SubizaTransport(apiUrl: apiUrl, session: resolved)
    }

    /// Mode A — self-service visitor session (anonymous or HMAC-identified).
    public static func selfService(
        apiUrl: String,
        workspaceId: String,
        identity: SubizaIdentity? = nil,
        storage: SubizaStorageAdapter? = nil,
        urlSession: URLSession? = nil
    ) -> SubizaSession {
        let session = SubizaSession(
            apiUrl: apiUrl,
            storage: storage ?? MemoryStorage(),
            urlSession: urlSession,
            ownsUrlSession: urlSession == nil
        )
        session.workspaceId = workspaceId
        session.identity = identity
        session.storageKey = "subiza:client:v1|\(session.transport.baseUrl)|\(workspaceId)|anonymous-token"
        return session
    }

    /// Mode B — externally-minted token session for bespoke integrations.
    public static func externalToken(
        apiUrl: String,
        urlSession: URLSession? = nil,
        tokenProvider: @escaping () async throws -> String
    ) -> SubizaSession {
        let session = SubizaSession(
            apiUrl: apiUrl,
            storage: MemoryStorage(),
            urlSession: urlSession,
            ownsUrlSession: urlSession == nil
        )
        session.tokenProvider = tokenProvider
        return session
    }

    /// Hidden registration hook so conversation controllers cascade into session teardown.
    internal func trackController(_ controller: SubizaConversationController) {
        lock.withLock { $0.controllers[ObjectIdentifier(controller)] = controller }
    }

    internal func untrackController(_ controller: SubizaConversationController) {
        lock.withLock { _ = $0.controllers.removeValue(forKey: ObjectIdentifier(controller)) }
    }

    private func clearRenewal() {
        let task = lock.withLock { state -> Task<Void, Never>? in
            let current = state.renewalTask
            state.renewalTask = nil
            return current
        }
        task?.cancel()
    }

    private func scheduleRenewal(token: String) {
        clearRenewal()
        let isDestroyed = lock.withLock { $0.destroyed }
        guard !isDestroyed else { return }
        guard let delayMs = renewalDelayMs(token: token) else { return } // non-sw1: rely on the reactive 401 path
        let task = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(max(delayMs, 0)) * 1_000_000)
            guard !Task.isCancelled else { return }
            await self?.runRenewal(attempt: 0)
        }
        lock.withLock { $0.renewalTask = task }
    }

    private func runRenewal(attempt: Int) async {
        do {
            try await renewToken()
        } catch {
            let isDestroyed = lock.withLock { $0.destroyed }
            guard !isDestroyed else { return }
            clearRenewal()
            let delayMs = renewalRetryDelayMs(attempt: attempt)
            let task = Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
                guard !Task.isCancelled else { return }
                await self?.runRenewal(attempt: attempt + 1)
            }
            lock.withLock { $0.renewalTask = task }
        }
    }

    private func performInit() async throws -> SubizaSessionInfo {
        guard let workspace = workspaceId else {
            throw SubizaSessionError.noActiveToken // init is only available in self-service mode
        }
        var body: [String: Any] = ["workspaceId": workspace]
        if let key = storageKey, let storedAnonymous = await storage.getItem(key), !storedAnonymous.isEmpty {
            body["anonymousToken"] = storedAnonymous
        }
        if let identity {
            if let userId = identity.userId { body["userId"] = userId }
            if let userHash = identity.userHash { body["userHash"] = userHash }
            if let name = identity.name { body["name"] = name }
            if let email = identity.email { body["email"] = email }
            if let locale = identity.locale { body["locale"] = locale }
            if let attributes = identity.attributes { body["attributes"] = attributes }
        }

        let data = try await transport.requestJson(method: "POST", path: "/api/v1/widget/init", body: body)

        let anonymousToken = optString(data, "anonymousToken")
        if let key = storageKey, !anonymousToken.isEmpty {
            // Persistence failure (full disk, revoked access) must never fail init.
            await storage.setItem(key, anonymousToken)
        }

        let result = SubizaSessionInfo.from(json: data)
        let realtime = lock.withLock { state -> SubizaRealtimeConnection? in
            state.currentToken = optNullableString(data, "sessionToken")
            state.info = result
            return state.realtimeInstance
        }
        realtime?.advanceLastSeq(result.lastSeq)
        return result
    }

    /// Acquires a fresh token regardless of mode; used by connect, renewal, and the 401 backstop.
    private func acquireToken() async throws -> SubizaSessionInfo? {
        if isSelfService {
            return try await performInit()
        }
        guard let provider = tokenProvider else { throw SubizaSessionError.noActiveToken }
        let token = try await provider()
        if token.isEmpty { throw SubizaSessionError.emptyTokenProvider }
        lock.withLock { $0.currentToken = token }
        return nil
    }

    /// Deduplicated token renewal — concurrent callers share one in-flight renewal.
    private func renewToken() async throws {
        let task = lock.withLock { state -> Task<Void, Error> in
            if let existing = state.renewalInFlight {
                return existing
            }
            let newTask = Task<Void, Error> { [weak self] in
                guard let self else { return }
                defer {
                    self.lock.withLock { $0.renewalInFlight = nil }
                }
                _ = try await self.acquireToken()
                let token = self.lock.withLock { $0.currentToken }
                if let token { self.scheduleRenewal(token: token) }
            }
            state.renewalInFlight = newTask
            return newTask
        }
        try await task.value
    }

    private func isTokenExpired(_ token: String) -> Bool {
        guard let claims = decodeSubizaToken(token) else { return false }
        return claims.exp * 1000 <= Int64(Date().timeIntervalSince1970 * 1000)
    }

    internal func ensureToken() async throws -> String {
        let (isDestroyed, token) = lock.withLock { ($0.destroyed, $0.currentToken) }
        if isDestroyed { throw SubizaSessionError.destroyed }
        if token == nil {
            _ = try await connect()
        } else if let token, isTokenExpired(token) {
            lock.withLock { $0.currentToken = nil }
            try await renewToken()
        }
        guard let resolved = lock.withLock({ $0.currentToken }) else {
            throw SubizaSessionError.noActiveToken
        }
        return resolved
    }

    /// Wraps every authenticated call: exactly one renew-and-retry on unexpected 401.
    private func authed<T>(_ fn: (String) async throws -> T) async throws -> T {
        let token = try await ensureToken()
        do {
            return try await fn(token)
        } catch let error as SubizaApiError {
            guard error.isUnauthorized else { throw error }
            try await renewToken()
            return try await fn(ensureToken())
        }
    }

    /// Connects the session: acquires the first token (running init in
    /// self-service mode) and arms proactive renewal. Concurrent callers share
    /// one attempt; failures allow re-connecting.
    @discardableResult
    public func connect() async throws -> SubizaSessionInfo? {
        let task = try lock.withLock { state -> Task<SubizaSessionInfo?, Error> in
            if state.destroyed {
                throw SubizaSessionError.destroyed
            }
            if let existing = state.connectTask {
                return existing
            }
            // The explicit specialization is load-bearing: without it the
            // closure's return type can't be inferred through the assignment.
            let newTask = Task<SubizaSessionInfo?, Error> { [weak self] in
                guard let self else { return nil }
                defer {
                    self.lock.withLock { $0.connectTask = nil }
                }
                let sessionInfo = try await self.acquireToken()
                let token = self.lock.withLock { $0.currentToken }
                if let token { self.scheduleRenewal(token: token) }
                return sessionInfo
            }
            state.connectTask = newTask
            return newTask
        }
        return try await task.value
    }

    /// Imperatively replace the token (external-token mode escape hatch).
    public func updateToken(_ token: String) {
        lock.withLock { $0.currentToken = token }
        scheduleRenewal(token: token)
    }

    // MARK: - Resource methods (PROTOCOL.md §4)

    public func listConversations() async throws -> [SubizaConversationSummary] {
        try await authed { token in
            let data = try await transport.requestJson(path: "/api/v1/client/conversations", token: token)
            return (jsonArray(data["conversations"]) ?? []).compactMap(jsonObject).map(SubizaConversationSummary.from)
        }
    }

    @discardableResult
    public func createConversation(
        subject: String? = nil,
        bodyMarkdown: String,
        attachmentIds: [String]? = nil
    ) async throws -> SubizaSendMessageResult {
        try await authed { token in
            var body: [String: Any] = ["bodyMarkdown": bodyMarkdown]
            if let subject { body["subject"] = subject }
            if let attachmentIds, !attachmentIds.isEmpty { body["attachmentIds"] = attachmentIds }
            let data = try await transport.requestJson(
                method: "POST",
                path: "/api/v1/client/conversations",
                body: body,
                token: token
            )
            return try self.parseSendResult(data)
        }
    }

    public func listMessages(conversationId: String) async throws -> [SubizaMessage] {
        try await authed { token in
            let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
            let encoded = conversationId.addingPercentEncoding(withAllowedCharacters: allowed) ?? conversationId
            let data = try await transport.requestJson(
                path: "/api/v1/client/conversations/\(encoded)/messages",
                token: token
            )
            return parseMessageArray(data["messages"])
        }
    }

    @discardableResult
    public func sendMessage(
        conversationId: String? = nil,
        subject: String? = nil,
        bodyMarkdown: String,
        attachmentIds: [String]? = nil,
        replyToEventId: String? = nil
    ) async throws -> SubizaSendMessageResult {
        try await authed { token in
            var body: [String: Any] = ["bodyMarkdown": bodyMarkdown]
            if let conversationId { body["conversationId"] = conversationId }
            if let subject { body["subject"] = subject }
            if let attachmentIds, !attachmentIds.isEmpty { body["attachmentIds"] = attachmentIds }
            if let replyToEventId { body["replyToEventId"] = replyToEventId }
            let data = try await transport.requestJson(
                method: "POST",
                path: "/api/v1/widget/messages",
                body: body,
                token: token
            )
            return try self.parseSendResult(data)
        }
    }

    private func parseSendResult(_ data: [String: Any]) throws -> SubizaSendMessageResult {
        guard let messageJson = jsonObject(data["message"]) else {
            throw SubizaApiError(status: 200, message: "send response missing message")
        }
        return SubizaSendMessageResult(
            conversationId: optString(data, "conversationId"),
            message: SubizaMessage.from(json: messageJson)
        )
    }

    @discardableResult
    public func uploadAttachment(file: SubizaAttachmentUpload) async throws -> SubizaAttachment {
        try await authed { token in
            let data = try await transport.requestForm(path: "/api/v1/widget/attachments", file: file, token: token)
            guard let attachmentJson = jsonObject(data["attachment"]) else {
                throw SubizaApiError(status: 200, message: "upload response missing attachment")
            }
            return SubizaAttachment.from(json: attachmentJson)
        }
    }

    @discardableResult
    public func registerPushDevice(
        platform: String, // 'ios' | 'android' | 'web'
        pushToken: String,
        appVersion: String? = nil,
        locale: String? = nil,
        timezone: String? = nil
    ) async throws -> Bool {
        try await authed { token in
            var body: [String: Any] = ["platform": platform, "pushToken": pushToken]
            if let appVersion { body["appVersion"] = appVersion }
            if let locale { body["locale"] = locale }
            if let timezone { body["timezone"] = timezone }
            let data = try await transport.requestJson(
                method: "POST",
                path: "/api/v1/widget/mobile/devices",
                body: body,
                token: token
            )
            return optBool(data, "registered")
        }
    }

    public func evaluateProactive(
        pageUrl: String? = nil,
        timeOnPageSeconds: Int64 = 0,
        events: [String] = [],
        attributes: [String: Any]? = nil
    ) async throws -> SubizaProactiveTrigger? {
        try await authed { token in
            var body: [String: Any] = ["timeOnPageSeconds": timeOnPageSeconds, "events": events]
            if let pageUrl { body["pageUrl"] = pageUrl }
            if let attributes { body["attributes"] = attributes }
            let data = try await transport.requestJson(
                method: "POST",
                path: "/api/v1/widget/proactive/evaluate",
                body: body,
                token: token
            )
            return jsonObject(data["trigger"]).map(SubizaProactiveTrigger.from)
        }
    }

    /// CSAT authenticates through the link token in the body — no bearer token.
    @discardableResult
    public func submitCsat(token: String, score: Int, comment: String? = nil) async throws -> Int {
        var body: [String: Any] = ["token": token, "score": score]
        if let comment { body["comment"] = comment }
        let data = try await transport.requestJson(method: "POST", path: "/api/v1/csat", body: body)
        return jsonObject(data["rating"]).map { Int(optInt64($0, "score", default: Int64(score))) } ?? score
    }

    /// Shared realtime connection, created lazily on first access.
    public func realtime() -> SubizaRealtimeConnection {
        lock.withLock { state in
            if let existing = state.realtimeInstance { return existing }
            let instance = SubizaRealtimeConnection(
                apiUrl: transport.baseUrl,
                urlSession: urlSession,
                getToken: { [weak self] in
                    guard let self else { throw SubizaSessionError.destroyed }
                    return try await self.ensureToken()
                },
                initialLastSeq: state.info?.lastSeq ?? 0,
                onAuthFailure: { [weak self] in
                    // The server actively rejected our token — force-expire it so
                    // the next reconnect mints a fresh one.
                    guard let self else { return }
                    self.lock.withLock { $0.currentToken = nil }
                    Task { [weak self] in
                        try? await self?.renewToken()
                        // renewal backoff handles retry on failure
                    }
                }
            )
            state.realtimeInstance = instance
            return instance
        }
    }

    /// Creates a headless conversation controller (PROTOCOL.md §6).
    ///
    /// Pass-through semantics: nil conversationId with `pinNull` false = follow
    /// the session's current conversation (bound lazily, even before connect);
    /// `pinNull` true pins "no conversation yet"; a string pins that conversation.
    @MainActor
    public func conversation(
        conversationId: String? = nil,
        pinNull: Bool = false,
        seedMessages: [SubizaMessage]? = nil,
        pollIntervalMs: Int64 = 5_000
    ) -> SubizaConversationController {
        SubizaConversationController(
            session: self,
            initialConversationId: conversationId,
            followSession: conversationId == nil && !pinNull,
            seedMessages: seedMessages,
            pollIntervalMs: pollIntervalMs
        )
    }

    /// Tears everything down: renewal tasks, realtime, controllers. Never throws.
    public func destroy() {
        let (realtime, tracked) = lock.withLock { state -> (SubizaRealtimeConnection?, [SubizaConversationController]) in
            state.destroyed = true
            let realtime = state.realtimeInstance
            state.realtimeInstance = nil
            let tracked = Array(state.controllers.values)
            state.controllers.removeAll()
            return (realtime, tracked)
        }

        clearRenewal()
        realtime?.close()
        for controller in tracked {
            Task { @MainActor in controller.destroy() }
        }
        if ownsUrlSession {
            transport.close()
        }
    }
}
