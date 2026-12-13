package xyz.subiza.sdk

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * Stateful end-user session — the single public entry point of the client
 * lane (PROTOCOL.md §2, §4).
 *
 * Owns everything consumers would otherwise reimplement badly:
 * - token acquisition (self-service `/init` or externally-minted `tokenProvider`)
 * - visitor continuity through a pluggable storage adapter (anonymousToken)
 * - proactive renewal scheduled from the token's embedded `exp` at ~90% of TTL
 * - a single renew-and-retry backstop when a request unexpectedly 401s
 * - the realtime connection and conversation controllers hanging off it
 */

/** Result of sending a message (PROTOCOL.md §4.4). */
data class SubizaSendMessageResult(
    val conversationId: String,
    val message: SubizaMessage,
)

// Renewal scheduling: renew at ~90% of remaining TTL, minimum 60s margin so
// clock skew and renewal latency never cut it close (PROTOCOL.md §2.4.1).
internal fun renewalDelayMs(token: String, nowMs: Long = System.currentTimeMillis()): Long? {
    val claims = decodeSubizaToken(token) ?: return null
    val remainingMs = claims.exp * 1000 - nowMs
    if (remainingMs <= 0) return 0
    val margin = maxOf(60_000.0, remainingMs * 0.1)
    return (remainingMs - margin).toLong().coerceIn(0, TimeUnit.DAYS.toMillis(7))
}

// Renewal failures retry forever with capped exponential backoff (PROTOCOL.md §2.4.2).
internal fun renewalRetryDelayMs(attempt: Int): Long {
    val ms = 5_000L * (1L shl attempt.coerceIn(0, 20))
    return minOf(ms, 5 * 60 * 1000L)
}

/**
 * The end-user session. Create with [selfService] or [externalToken], then
 * either [connect] explicitly or let the first authed call connect lazily.
 */
class SubizaSession private constructor(
    val apiUrl: String,
    private val storage: SubizaStorageAdapter,
    private val scope: CoroutineScope,
    private val okHttpClient: OkHttpClient,
    ownsClient: Boolean,
) {
    private var workspaceId: String? = null
    private var identity: SubizaIdentity? = null
    private var tokenProvider: (suspend () -> String)? = null
    private var storageKey: String? = null

    private val transport = SubizaTransport(apiUrl, okHttpClient, ownsClient = ownsClient)

    // Supervised child of the host scope: destroy() cancels OUR subtree without
    // ever touching a scope the host owns.
    private val sessionJob = SupervisorJob(scope.coroutineContext[Job])
    private val internalScope = CoroutineScope(scope.coroutineContext + sessionJob)

    @Volatile
    private var currentToken: String? = null

    /** Init payload after connect in self-service mode; null in external-token mode. */
    @Volatile
    var info: SubizaSessionInfo? = null
        private set

    private val connectMutex = Mutex()
    private var connectJob: Deferred<SubizaSessionInfo?>? = null
    private var renewalJob: Job? = null
    private val renewalMutex = Mutex()
    private var renewalInFlight: Deferred<Unit>? = null

    @Volatile
    private var destroyed = false
    private val realtimeLock = Any()
    private var realtimeInstance: SubizaRealtimeConnection? = null
    private val controllers = java.util.Collections.synchronizedSet(mutableSetOf<SubizaConversationController>())

    val isSelfService: Boolean get() = workspaceId != null

    companion object {
        /** Mode A — self-service visitor session (anonymous or HMAC-identified). */
        fun selfService(
            apiUrl: String,
            workspaceId: String,
            identity: SubizaIdentity? = null,
            storage: SubizaStorageAdapter? = null,
            okHttpClient: OkHttpClient? = null,
            scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
        ): SubizaSession {
            val client = okHttpClient ?: OkHttpClient()
            val session = SubizaSession(
                apiUrl,
                storage ?: MemoryStorage(),
                scope,
                client,
                ownsClient = okHttpClient == null,
            )
            session.workspaceId = workspaceId
            session.identity = identity
            session.storageKey = "subiza:client:v1|${session.transport.baseUrl}|$workspaceId|anonymous-token"
            return session
        }

        /** Mode B — externally-minted token session for bespoke integrations. */
        fun externalToken(
            apiUrl: String,
            okHttpClient: OkHttpClient? = null,
            scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
            tokenProvider: suspend () -> String,
        ): SubizaSession {
            val client = okHttpClient ?: OkHttpClient()
            val session = SubizaSession(
                apiUrl,
                MemoryStorage(),
                scope,
                client,
                ownsClient = okHttpClient == null,
            )
            session.tokenProvider = tokenProvider
            return session
        }
    }

    /** Hidden registration hook so conversation controllers cascade into session teardown. */
    internal fun trackController(controller: SubizaConversationController) {
        controllers.add(controller)
    }

    internal fun untrackController(controller: SubizaConversationController) {
        controllers.remove(controller)
    }

    private fun clearRenewal() {
        renewalJob?.cancel()
        renewalJob = null
    }

    private fun scheduleRenewal(token: String) {
        clearRenewal()
        if (destroyed) return
        val delayMs = renewalDelayMs(token) ?: return // non-sw1: rely on the reactive 401 path
        renewalJob = internalScope.launch {
            delay(delayMs)
            runRenewal(0)
        }
    }

    private suspend fun runRenewal(attempt: Int) {
        try {
            renewToken()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (destroyed) return
            clearRenewal()
            renewalJob = internalScope.launch {
                delay(renewalRetryDelayMs(attempt))
                runRenewal(attempt + 1)
            }
        }
    }

    private suspend fun performInit(): SubizaSessionInfo {
        val workspace = workspaceId ?: throw IllegalStateException("init is only available in self-service mode")
        val key = storageKey
        val storedAnonymous = key?.let {
            try {
                storage.getItem(it)?.ifEmpty { null }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
        }
        val body = JSONObject()
            .put("workspaceId", workspace)
        storedAnonymous?.let { body.put("anonymousToken", it) }
        identity?.let { id ->
            id.userId?.let { body.put("userId", it) }
            id.userHash?.let { body.put("userHash", it) }
            id.name?.let { body.put("name", it) }
            id.email?.let { body.put("email", it) }
            id.locale?.let { body.put("locale", it) }
            id.attributes?.let { body.put("attributes", JSONObject(it)) }
        }

        val data = transport.requestJson(method = "POST", path = "/api/v1/widget/init", body = body)

        val anonymousToken = data.optString("anonymousToken", "")
        if (key != null && anonymousToken.isNotEmpty()) {
            // Persistence failure (full disk, revoked access) must never fail init.
            try {
                storage.setItem(key, anonymousToken)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // ignore
            }
        }
        currentToken = data.optString("sessionToken", "").ifEmpty { null }

        val brandingJson = data.optJSONObject("branding")
        val result = SubizaSessionInfo(
            contactId = data.optString("contactId", ""),
            conversationId = if (data.has("conversationId") && !data.isNull("conversationId")) {
                data.optString("conversationId")
            } else {
                null
            },
            merged = data.optBoolean("merged", false),
            csatUrl = if (data.has("csatUrl") && !data.isNull("csatUrl")) data.optString("csatUrl") else null,
            supportOnline = data.optBoolean("supportOnline", false),
            lastSeq = data.optLong("lastSeq", 0),
            branding = brandingJson?.let(SubizaBranding::fromJson)
                ?: SubizaBranding("", "#1D4ED8", "en", null, false),
            messages = parseMessageArray(data.optJSONArray("messages")),
        )
        info = result
        synchronized(realtimeLock) { realtimeInstance }?.advanceLastSeq(result.lastSeq)
        return result
    }

    /** Acquires a fresh token regardless of mode; used by connect, renewal, and the 401 backstop. */
    private suspend fun acquireToken(): SubizaSessionInfo? {
        if (isSelfService) {
            return performInit()
        }
        val provider = tokenProvider ?: throw IllegalStateException("no token provider configured")
        val token = provider()
        if (token.isEmpty()) throw IllegalStateException("Subiza tokenProvider returned an empty token")
        currentToken = token
        return null
    }

    /** Deduplicated token renewal — concurrent callers share one in-flight renewal. */
    private suspend fun renewToken() {
        val deferred = renewalMutex.withLock {
            renewalInFlight ?: internalScope.async {
                try {
                    acquireToken()
                    currentToken?.let(::scheduleRenewal)
                    Unit
                } finally {
                    withContext(NonCancellable) {
                        renewalMutex.withLock { renewalInFlight = null }
                    }
                }
            }.also { renewalInFlight = it }
        }
        deferred.await()
    }

    private fun isTokenExpired(token: String): Boolean {
        val claims = decodeSubizaToken(token) ?: return false
        return claims.exp * 1000 <= System.currentTimeMillis()
    }

    private suspend fun ensureToken(): String {
        if (destroyed) throw IllegalStateException("Subiza session has been destroyed")
        val token = currentToken
        if (token == null) {
            connect()
        } else if (isTokenExpired(token)) {
            currentToken = null
            renewToken()
        }
        return currentToken ?: throw IllegalStateException("Subiza session has no active token")
    }

    /** Wraps every authenticated call: exactly one renew-and-retry on unexpected 401. */
    private suspend fun <T> authed(fn: suspend (String) -> T): T {
        val token = ensureToken()
        try {
            return fn(token)
        } catch (error: SubizaApiError) {
            if (!error.isUnauthorized) throw error
            renewToken()
            return fn(ensureToken())
        }
    }

    /**
     * Connects the session: acquires the first token (running init in
     * self-service mode) and arms proactive renewal. Concurrent callers share
     * one attempt; failures allow re-connecting.
     */
    suspend fun connect(): SubizaSessionInfo? {
        if (destroyed) throw IllegalStateException("Subiza session has been destroyed")
        val deferred = connectMutex.withLock {
            connectJob ?: run {
                lateinit var created: Deferred<SubizaSessionInfo?>
                created = internalScope.async {
                    try {
                        val sessionInfo = acquireToken()
                        currentToken?.let(::scheduleRenewal)
                        sessionInfo
                    } finally {
                        withContext(NonCancellable) {
                            connectMutex.withLock {
                                if (connectJob === created) connectJob = null
                            }
                        }
                    }
                }
                connectJob = created
                created
            }
        }
        return deferred.await()
    }

    /** Imperatively replace the token (external-token mode escape hatch). */
    fun updateToken(token: String) {
        currentToken = token
        scheduleRenewal(token)
    }

    // --- Resource methods (PROTOCOL.md §4) ---

    suspend fun listConversations(): List<SubizaConversationSummary> = authed { token ->
        val data = transport.requestJson(path = "/api/v1/client/conversations", token = token)
        data.optJSONArray("conversations")?.let { array ->
            (0 until array.length()).mapNotNull { index ->
                array.optJSONObject(index)?.let(SubizaConversationSummary::fromJson)
            }
        } ?: emptyList()
    }

    suspend fun createConversation(
        subject: String? = null,
        bodyMarkdown: String,
        attachmentIds: List<String>? = null,
    ): SubizaSendMessageResult = authed { token ->
        val body = JSONObject()
        subject?.let { body.put("subject", it) }
        body.put("bodyMarkdown", bodyMarkdown)
        if (!attachmentIds.isNullOrEmpty()) body.put("attachmentIds", org.json.JSONArray(attachmentIds))
        val data = transport.requestJson(
            method = "POST",
            path = "/api/v1/client/conversations",
            body = body,
            token = token,
        )
        parseSendResult(data)
    }

    suspend fun listMessages(conversationId: String): List<SubizaMessage> = authed { token ->
        val encodedId = java.net.URLEncoder.encode(conversationId, "UTF-8").replace("+", "%20")
        val data = transport.requestJson(
            path = "/api/v1/client/conversations/$encodedId/messages",
            token = token,
        )
        parseMessageArray(data.optJSONArray("messages"))
    }

    suspend fun sendMessage(
        conversationId: String? = null,
        subject: String? = null,
        bodyMarkdown: String,
        attachmentIds: List<String>? = null,
        replyToEventId: String? = null,
    ): SubizaSendMessageResult = authed { token ->
        val body = JSONObject()
        conversationId?.let { body.put("conversationId", it) }
        subject?.let { body.put("subject", it) }
        body.put("bodyMarkdown", bodyMarkdown)
        if (!attachmentIds.isNullOrEmpty()) body.put("attachmentIds", org.json.JSONArray(attachmentIds))
        replyToEventId?.let { body.put("replyToEventId", it) }
        val data = transport.requestJson(method = "POST", path = "/api/v1/widget/messages", body = body, token = token)
        parseSendResult(data)
    }

    private fun parseSendResult(data: JSONObject): SubizaSendMessageResult {
        val message = data.optJSONObject("message")
            ?: throw SubizaApiError(200, "send response missing message")
        return SubizaSendMessageResult(
            conversationId = data.optString("conversationId", ""),
            message = SubizaMessage.fromJson(message),
        )
    }

    suspend fun uploadAttachment(file: SubizaAttachmentUpload): SubizaAttachment = authed { token ->
        val data = transport.requestForm(path = "/api/v1/widget/attachments", file = file, token = token)
        val attachment = data.optJSONObject("attachment")
            ?: throw SubizaApiError(200, "upload response missing attachment")
        SubizaAttachment.fromJson(attachment)
    }

    suspend fun registerPushDevice(
        platform: String, // 'ios' | 'android' | 'web'
        pushToken: String,
        appVersion: String? = null,
        locale: String? = null,
        timezone: String? = null,
    ): Boolean = authed { token ->
        val body = JSONObject()
            .put("platform", platform)
            .put("pushToken", pushToken)
        appVersion?.let { body.put("appVersion", it) }
        locale?.let { body.put("locale", it) }
        timezone?.let { body.put("timezone", it) }
        val data = transport.requestJson(method = "POST", path = "/api/v1/widget/mobile/devices", body = body, token = token)
        data.optBoolean("registered", false)
    }

    suspend fun evaluateProactive(
        pageUrl: String? = null,
        timeOnPageSeconds: Long = 0,
        events: List<String> = emptyList(),
        attributes: Map<String, Any?>? = null,
    ): SubizaProactiveTrigger? = authed { token ->
        val body = JSONObject()
        pageUrl?.let { body.put("pageUrl", it) }
        body.put("timeOnPageSeconds", timeOnPageSeconds)
        body.put("events", org.json.JSONArray(events))
        attributes?.let { body.put("attributes", JSONObject(it)) }
        val data = transport.requestJson(method = "POST", path = "/api/v1/widget/proactive/evaluate", body = body, token = token)
        data.optJSONObject("trigger")?.let(SubizaProactiveTrigger::fromJson)
    }

    /** CSAT authenticates through the link token in the body — no bearer token. */
    suspend fun submitCsat(token: String, score: Int, comment: String? = null): Int {
        val body = JSONObject()
            .put("token", token)
            .put("score", score)
        comment?.let { body.put("comment", it) }
        val data = transport.requestJson(method = "POST", path = "/api/v1/csat", body = body)
        return data.optJSONObject("rating")?.optInt("score", score) ?: score
    }

    /** Shared realtime connection, created lazily on first access. */
    fun realtime(): SubizaRealtimeConnection = synchronized(realtimeLock) {
        realtimeInstance?.let { return@synchronized it }
        val instance = SubizaRealtimeConnection(
            apiUrl = transport.baseUrl,
            client = okHttpClient,
            getToken = { ensureToken() },
            initialLastSeq = info?.lastSeq ?: 0,
            onAuthFailure = {
                // The server actively rejected our token — force-expire it so
                // the next reconnect mints a fresh one.
                currentToken = null
                internalScope.launch {
                    try {
                        renewToken()
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        // renewal backoff handles retry
                    }
                }
            },
        )
        realtimeInstance = instance
        instance
    }

    /**
     * Creates a headless conversation controller (PROTOCOL.md §6).
     *
     * Pass-through semantics: null conversationId with [pinNull] false = follow
     * the session's current conversation (bound lazily, even before connect);
     * [pinNull] true pins "no conversation yet"; a string pins that conversation.
     */
    fun conversation(
        conversationId: String? = null,
        pinNull: Boolean = false,
        seedMessages: List<SubizaMessage>? = null,
        pollIntervalMs: Long = 5_000,
    ): SubizaConversationController = SubizaConversationController(
        session = this,
        initialConversationId = conversationId,
        followSession = conversationId == null && !pinNull,
        seedMessages = seedMessages,
        pollIntervalMs = pollIntervalMs,
        scope = internalScope,
    )

    /** Tears everything down: renewal jobs, realtime, controllers. Never throws. */
    fun destroy() {
        destroyed = true
        clearRenewal()
        try {
            realtimeInstance?.close()
        } catch (e: Exception) {
            // never throw during teardown
        }
        realtimeInstance = null
        controllers.toList().forEach { it.destroy() }
        controllers.clear()
        transport.close()
        sessionJob.cancel()
    }
}
