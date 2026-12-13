package xyz.subiza.sdk

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import kotlin.math.min
import kotlin.random.Random

/**
 * Realtime transport for the `/ws/widget` protocol (PROTOCOL.md §5), Kotlin port.
 *
 * Owns the socket lifecycle completely: initial sync by `lastSeq`, ping
 * keepalive, exponential-backoff reconnect with jitter, and token refresh per
 * reconnect attempt through the injected `getToken` callback. Consumers only
 * subscribe to typed events and send presence frames.
 */

/** Events emitted by the realtime connection (PROTOCOL.md §5.3). */
sealed interface SubizaRealtimeEvent {
    /** Socket connectivity changed; poll-based fallback should key off this. */
    data class Connection(val connected: Boolean) : SubizaRealtimeEvent

    /** A live public timeline event for this contact. */
    data class MessageCreated(val message: SubizaMessage) : SubizaRealtimeEvent

    /** Catch-up batch answering our sync request after (re)connect. */
    data class SyncBatch(val events: List<SubizaMessage>, val lastSeq: Long) : SubizaRealtimeEvent

    /** Server cannot diff-sync (gap too large) — consumers must refetch over REST. */
    data class SyncRequired(val reason: String) : SubizaRealtimeEvent

    /** Snapshot of currently typing actors in a conversation; agents only matter. */
    data class Typing(val conversationId: String, val typers: List<SubizaTypingActor>) : SubizaRealtimeEvent

    /** An agent read the conversation up to `seqNum` (contact reads are not echoed). */
    data class MessageRead(
        val conversationId: String,
        val seqNum: Long,
        val readerType: String,
        val readAt: String,
    ) : SubizaRealtimeEvent

    /** Workspace support presence changed. */
    data class SupportPresence(val online: Boolean, val onlineAgents: Int) : SubizaRealtimeEvent

    /** Server-side error frame or unparseable payload. */
    data class Error(val message: String) : SubizaRealtimeEvent
}

internal fun buildWidgetWsUrl(apiUrl: String, token: String): String {
    val base = apiUrl.trim().trimEnd('/')
        .replaceFirst(Regex("^http", RegexOption.IGNORE_CASE), "ws")
    return "$base/ws/widget?token=" + java.net.URLEncoder.encode(token, "UTF-8")
}

/**
 * The realtime connection handle. Events flow through [events]; the socket
 * connects lazily when [start] is called (the session calls it on the first
 * subscriber). End with [close] — permanent, never throws.
 */
class SubizaRealtimeConnection internal constructor(
    private val apiUrl: String,
    private val client: OkHttpClient,
    private val getToken: suspend () -> String,
    initialLastSeq: Long = 0,
    private val onAuthFailure: (() -> Unit)? = null,
    // Timing is injectable for tests; production uses protocol defaults.
    private val pingIntervalMs: Long = 25_000,
    private val maxBackoffMs: Long = 15_000,
    private val baseBackoffMs: Long = 500,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private val _events = MutableSharedFlow<SubizaRealtimeEvent>(extraBufferCapacity = 256)

    /** Typed event stream — replay 0, so read [connected]/[lastSeq] for the present. */
    val events: SharedFlow<SubizaRealtimeEvent> = _events

    @Volatile
    private var socket: WebSocket? = null

    @Volatile
    private var closed = false

    @Volatile
    var connected: Boolean = false
        private set

    /** Current sync cursor; advances as live frames arrive. */
    @Volatile
    var lastSeq: Long = initialLastSeq
        private set

    private val stateLock = Any()
    private var attempt = 0
    private var reconnectJob: Job? = null
    private var pingJob: Job? = null
    private val connectGeneration = java.util.concurrent.atomic.AtomicInteger(0)
    private val started = java.util.concurrent.atomic.AtomicBoolean(false)

    /** Connect lazily on first subscription; idempotent. */
    fun start() {
        if (started.compareAndSet(false, true)) {
            scope.launch { connect() }
        }
    }

    fun advanceLastSeq(seq: Long) {
        if (seq > lastSeq) lastSeq = seq
    }

    private fun emit(event: SubizaRealtimeEvent) {
        _events.tryEmit(event)
    }

    private fun setConnected(value: Boolean) {
        synchronized(stateLock) {
            if (connected == value) return
            connected = value
        }
        emit(SubizaRealtimeEvent.Connection(value))
    }

    private fun scheduleReconnect() {
        val delayMs = synchronized(stateLock) {
            if (closed || reconnectJob?.isActive == true) return
            val exponential = baseBackoffMs * (1L shl min(attempt, 20))
            val computed = min(maxBackoffMs, exponential) + Random.nextLong(0, 400)
            attempt += 1
            computed
        }
        val job = scope.launch {
            delay(delayMs)
            connect()
        }
        synchronized(stateLock) {
            if (closed) {
                job.cancel()
            } else {
                reconnectJob = job
            }
        }
    }

    private fun handleFrame(raw: String) {
        val decoded = try {
            JSONObject(raw)
        } catch (e: org.json.JSONException) {
            return
        }
        when (decoded.optString("type")) {
            "timeline.event.created" -> {
                val message = decoded.optJSONObject("message") ?: return
                val parsed = SubizaMessage.fromJson(message)
                if (parsed.seqNum > lastSeq) lastSeq = parsed.seqNum
                emit(SubizaRealtimeEvent.MessageCreated(parsed))
            }
            "sync.batch" -> {
                val events = parseMessageArray(decoded.optJSONArray("events"))
                val batchLastSeq = decoded.optLong("lastSeq", lastSeq)
                if (batchLastSeq > lastSeq) lastSeq = batchLastSeq
                emit(SubizaRealtimeEvent.SyncBatch(events, batchLastSeq))
            }
            "sync.required" -> emit(SubizaRealtimeEvent.SyncRequired(decoded.optString("reason", "")))
            "presence.typing" -> {
                val typers = decoded.optJSONArray("typers")?.let { array ->
                    (0 until array.length()).mapNotNull { index ->
                        array.optJSONObject(index)?.let(SubizaTypingActor::fromJson)
                    }
                } ?: emptyList()
                emit(SubizaRealtimeEvent.Typing(decoded.optString("conversationId", ""), typers))
            }
            "message.read" -> emit(
                SubizaRealtimeEvent.MessageRead(
                    conversationId = decoded.optString("conversationId", ""),
                    seqNum = decoded.optLong("seqNum", 0),
                    readerType = if (decoded.optString("readerType") == "contact") "contact" else "agent",
                    readAt = decoded.optString("readAt", ""),
                ),
            )
            "presence.support" -> emit(
                SubizaRealtimeEvent.SupportPresence(
                    online = decoded.optBoolean("online", false),
                    onlineAgents = decoded.optInt("onlineAgents", 0),
                ),
            )
            "error" -> emit(SubizaRealtimeEvent.Error(decoded.optString("message", "Realtime error")))
            // pong and unknown frames carry no consumer value.
        }
    }

    private suspend fun connect() {
        if (closed) return
        val generation = connectGeneration.incrementAndGet()

        val token = try {
            getToken()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Token renewal itself failed (offline/expired provider) — back off and retry.
            if (generation == connectGeneration.get()) scheduleReconnect()
            return
        }
        if (closed || generation != connectGeneration.get()) return

        val request = Request.Builder().url(buildWidgetWsUrl(apiUrl, token)).build()
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val shouldClose = synchronized(stateLock) {
                    if (closed || generation != connectGeneration.get()) {
                        true
                    } else {
                        attempt = 0
                        false
                    }
                }
                if (shouldClose) {
                    webSocket.close(1000, null)
                    return
                }
                setConnected(true)
                webSocket.send(JSONObject().put("type", "sync").put("lastSeq", lastSeq).toString())
                val newPing = scope.launch {
                    while (isActive) {
                        delay(pingIntervalMs)
                        socket?.send(JSONObject().put("type", "ping").toString())
                    }
                }
                synchronized(stateLock) {
                    pingJob?.cancel()
                    if (closed) newPing.cancel() else pingJob = newPing
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (closed || generation != connectGeneration.get()) return
                handleFrame(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                handleSocketEnd(webSocket, code, generation)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                val code = if (response?.code == 401) 1008 else -1
                handleSocketEnd(webSocket, code, generation)
            }
        }
        synchronized(stateLock) {
            if (closed || generation != connectGeneration.get()) return
            socket = client.newWebSocket(request, listener)
        }
    }

    private fun handleSocketEnd(ended: WebSocket, code: Int, generation: Int) {
        synchronized(stateLock) {
            if (closed || generation != connectGeneration.get()) return
            if (socket !== ended) return
            socket = null
            pingJob?.cancel()
            pingJob = null
        }
        setConnected(false)
        if (code == 1008) {
            // Token rejected — force the session layer to mint a fresh one
            // before the next attempt rather than retrying the dead token forever.
            onAuthFailure?.invoke()
        }
        scheduleReconnect()
    }

    fun sendTyping(conversationId: String, isTyping: Boolean) {
        socket?.send(
            JSONObject()
                .put("type", "presence.typing")
                .put("conversationId", conversationId)
                .put("isTyping", isTyping)
                .toString(),
        )
    }

    fun sendReadReceipt(conversationId: String, seqNum: Long): Boolean {
        val current = socket ?: return false
        return current.send(
            JSONObject()
                .put("type", "message.read")
                .put("conversationId", conversationId)
                .put("seqNum", seqNum)
                .toString(),
        )
    }

    /** Permanently closes the connection; no further reconnects. Never throws. */
    fun close() {
        val current: WebSocket?
        synchronized(stateLock) {
            closed = true
            connectGeneration.incrementAndGet()
            pingJob?.cancel()
            pingJob = null
            reconnectJob?.cancel()
            reconnectJob = null
            current = socket
            socket = null
        }
        try {
            current?.close(1000, null)
        } catch (e: Exception) {
            // close() must never throw during teardown.
        }
        setConnected(false)
        scope.cancel()
    }
}
