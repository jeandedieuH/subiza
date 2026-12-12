import Foundation

// Stateful end-user session — the single public entry point of the client
// lane (PROTOCOL.md §2, §4).
//
// Owns everything consumers would otherwise reimplement badly:
// - token acquisition (self-service `/init` or externally-minted `tokenProvider`)
// - visitor continuity through a pluggable storage adapter (anonymousToken)
// - proactive renewal scheduled from the token's embedded `exp` at ~90% of TTL
// - a single renew-and-retry backstop when a request unexpectedly 401s
// - the realtime connection and conversation controllers hanging off it

/// Result of sending a message (PROTOCOL.md §4.4).
public struct SubizaSendMessageResult: Sendable {
    public let conversationId: String
    public let message: SubizaMessage
}

/// Errors raised by session lifecycle misuse (destroyed sessions, empty providers).
public enum SubizaSessionError: Error, Equatable {
    case destroyed
    case noActiveToken
    case emptyTokenProvider
    case missingMessageInResponse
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
    public let apiUrl: String

    private let storage: SubizaStorageAdapter
    private let urlSession: URLSession
    private let ownsUrlSession: Bool
    private let transport: SubizaTransport

    private var workspaceId: String?
    private var identity: SubizaIdentity?
    private var tokenProvider: (() async throws -> String)?
    private var storageKey: String?

    private let lock = NSLock()
    private var currentToken: String?
    private var _info: SubizaSessionInfo?
    private var connectTask: Task<SubizaSessionInfo?, Error>?
    private var renewalTask: Task<Void, Never>?
    private var renewalInFlight: Task<Void, Error>?
    private var destroyed = false
    private var realtimeInstance: SubizaRealtimeConnection?
    private var controllers: [ObjectIdentifier: SubizaConversationController] = [:]

    /// Init payload after connect in self-service mode; nil in external-token mode.
    public var info: SubizaSessionInfo? {
        lock.lock()
        defer { lock.unlock() }
        return _info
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
        lock.lock()
        controllers[ObjectIdentifier(controller)] = controller
        lock.unlock()
    }

    internal func untrackController(_ controller: SubizaConversationController) {
        lock.lock()
        controllers.removeValue(forKey: ObjectIdentifier(controller))
        lock.unlock()
    }

    private func clearRenewal() {
        lock.lock()
        renewalTask?.cancel()
        renewalTask = nil
        lock.unlock()
    }

    private func scheduleRenewal(token: String) {
        clearRenewal()
        lock.lock()
        guard !destroyed else {
            lock.unlock()
            return
        }
        lock.unlock()
        guard let delayMs = renewalDelayMs(token: token) else { return } // non-sw1: rely on the reactive 401 path
        renewalTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(max(delayMs, 0)) * 1_000_000)
            guard !Task.isCancelled else { return }
            await self?.runRenewal(attempt: 0)
        }
    }

    private func runRenewal(attempt: Int) async {
        do {
            try await renewToken()
        } catch {
            lock.lock()
            let isDestroyed = destroyed
            lock.unlock()
            guard !isDestroyed else { return }
            clearRenewal()
            let delayMs = renewalRetryDelayMs(attempt: attempt)
            renewalTask = Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
                guard !Task.isCancelled else { return }
                await self?.runRenewal(attempt: attempt + 1)
            }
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
        if let key = storageKey {
            // Persistence failure (full disk, revoked access) must never fail init.
            await storage.setItem(key, anonymousToken)
        }
        lock.lock()
        currentToken = optNullableString(data, "sessionToken")
        lock.unlock()

        let result = SubizaSessionInfo.from(json: data)
        lock.lock()
        _info = result
        lock.unlock()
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
        lock.lock()
        currentToken = token
        lock.unlock()
        return nil
    }

    /// Deduplicated token renewal — concurrent callers share one in-flight renewal.
    private func renewToken() async throws {
        lock.lock()
        let task: Task<Void, Error>
        if let existing = renewalInFlight {
            task = existing
        } else {
            let newTask = Task { [weak self] in
                guard let self else { return }
                defer {
                    self.lock.lock()
                    self.renewalInFlight = nil
                    self.lock.unlock()
                }
                _ = try await self.acquireToken()
                self.lock.lock()
                let token = self.currentToken
                self.lock.unlock()
                if let token { self.scheduleRenewal(token: token) }
            }
            renewalInFlight = newTask
            task = newTask
        }
        lock.unlock()
        try await task.value
    }

    internal func ensureToken() async throws -> String {
        lock.lock()
        let isDestroyed = destroyed
        let token = currentToken
        lock.unlock()
        if isDestroyed { throw SubizaSessionError.destroyed }
        if token == nil {
            _ = try await connect()
        }
        lock.lock()
        let resolved = currentToken
        lock.unlock()
        guard let resolved else { throw SubizaSessionError.noActiveToken }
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
        lock.lock()
        if destroyed {
            lock.unlock()
            throw SubizaSessionError.destroyed
        }
        let task: Task<SubizaSessionInfo?, Error>
        if let existing = connectTask {
            task = existing
        } else {
            let newTask = Task { [weak self] in
                guard let self else { return nil }
                let sessionInfo = try await self.acquireToken()
                self.lock.lock()
                let token = self.currentToken
                self.lock.unlock()
                if let token { self.scheduleRenewal(token: token) }
                return sessionInfo
            }
            connectTask = newTask
            task = newTask
        }
        lock.unlock()
        // Clearing unconditionally is correct for single-flight: a new connect
        // only starts when none is in flight, and once this one settles the
        // next caller must be allowed to retry.
        defer {
            lock.lock()
            connectTask = nil
            lock.unlock()
        }
        return try await task.value
    }

    /// Imperatively replace the token (external-token mode escape hatch).
    public func updateToken(_ token: String) {
        lock.lock()
        currentToken = token
        lock.unlock()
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
            let encoded = conversationId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? conversationId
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
        events: [String] = []
    ) async throws -> SubizaProactiveTrigger? {
        try await authed { token in
            var body: [String: Any] = ["timeOnPageSeconds": timeOnPageSeconds, "events": events]
            if let pageUrl { body["pageUrl"] = pageUrl }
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
        lock.lock()
        defer { lock.unlock() }
        if let existing = realtimeInstance { return existing }
        let instance = SubizaRealtimeConnection(
            apiUrl: transport.baseUrl,
            urlSession: urlSession,
            getToken: { [weak self] in
                guard let self else { throw SubizaSessionError.destroyed }
                return try await self.ensureToken()
            },
            initialLastSeq: _info?.lastSeq ?? 0,
            onAuthFailure: { [weak self] in
                // The server actively rejected our token — force-expire it so
                // the next reconnect mints a fresh one.
                guard let self else { return }
                self.lock.lock()
                self.currentToken = nil
                self.lock.unlock()
                Task { [weak self] in
                    try? await self?.renewToken()
                    // renewal backoff handles retry on failure
                }
            }
        )
        realtimeInstance = instance
        return instance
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
        lock.lock()
        destroyed = true
        let realtime = realtimeInstance
        realtimeInstance = nil
        let tracked = Array(controllers.values)
        controllers.removeAll()
        lock.unlock()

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
