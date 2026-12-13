package xyz.subiza.sdk

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Headless conversation controller — the framework-agnostic chat state
 * machine (PROTOCOL.md §6), Kotlin port.
 *
 * Owns everything a chat UI would otherwise hand-roll: initial REST load,
 * realtime merge with dedupe and seq ordering, optimistic sends with failure
 * marking, typing-indicator state with safety expiry, outbound typing
 * throttling (3s idle), read receipts in both directions, and the polling
 * fallback when the socket is disconnected.
 */

private const val TYPING_IDLE_MS = 3_000L
private const val TYPING_ACTOR_EXPIRY_MS = 7_000L

/** A wire message plus client-local delivery state for optimistic sends. */
data class SubizaControllerMessage(
    val message: SubizaMessage,
    /** Present only on local echoes not yet confirmed by the server: 'pending' | 'failed'. */
    val localState: String? = null,
    /** Stable local id for pending/failed echoes (never collides with server ids). */
    val localId: String? = null,
) {
    val id: String get() = message.id
    val conversationId: String get() = message.conversationId
    val seqNum: Long get() = message.seqNum
    val actorType: SubizaActorType get() = message.actorType
    val actorName: String? get() = message.actorName
    val bodyMarkdown: String get() = message.bodyMarkdown
    val attachments: List<SubizaAttachment> get() = message.attachments
    val deliveryStatus: SubizaDeliveryStatus? get() = message.deliveryStatus
    val readAt: String? get() = message.readAt
    val createdAt: String get() = message.createdAt
}

/** Immutable snapshot of the conversation state machine (PROTOCOL.md §6.1). */
data class SubizaConversationState(
    val conversationId: String? = null,
    val messages: List<SubizaControllerMessage> = emptyList(),
    /** idle → loading → ready; error when the initial load or refresh failed. */
    val status: String = "idle",
    val error: String? = null,
    val sending: Boolean = false,
    /** Agents currently typing, snapshot semantics with client-side safety expiry. */
    val typingActors: List<SubizaTypingActor> = emptyList(),
    /** Whether the realtime socket is connected; polling fallback covers gaps. */
    val connected: Boolean = false,
    val supportOnline: Boolean = false,
)

internal data class PendingInput(
    val bodyMarkdown: String,
    val attachmentIds: List<String>?,
    val replyToEventId: String?,
)

private data class QueuedSend(
    val localId: String,
    val completion: CompletableDeferred<Unit> = CompletableDeferred(),
)

private fun currentUtcIso8601(): String {
    val formatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    formatter.timeZone = TimeZone.getTimeZone("UTC")
    return formatter.format(Date())
}

/**
 * Union-by-id merge, never replacement (PROTOCOL.md §6.3). Kotlin's sortBy is
 * stable, so equal keys (multiple echoes sharing the sentinel seq) keep
 * insertion order — the same guarantee the TS implementation relies on.
 */
fun mergeMessages(
    existing: List<SubizaControllerMessage>,
    incoming: List<SubizaMessage>,
): List<SubizaControllerMessage> {
    if (incoming.isEmpty()) return existing
    val indexById = HashMap<String, Int>(existing.size)
    existing.forEachIndexed { idx, item -> indexById[item.id] = idx }
    val next = existing.toMutableList()
    var changed = false
    var added = false
    for (message in incoming) {
        val existingIdx = indexById[message.id]
        if (existingIdx == null) {
            indexById[message.id] = next.size
            next.add(SubizaControllerMessage(message))
            changed = true
            added = true
        } else {
            val current = next[existingIdx]
            if (
                current.localState == null &&
                (current.message.deliveryStatus != message.deliveryStatus ||
                    current.message.deliveredAt != message.deliveredAt ||
                    current.message.readAt != message.readAt)
            ) {
                next[existingIdx] = SubizaControllerMessage(message)
                changed = true
            }
        }
    }
    if (!changed) return existing
    if (!added) return next
    // Local echoes sort after confirmed messages; equal keys keep insertion
    // order because sortedWith is stable (the same guarantee TS relies on).
    return next.sortedWith(
        compareBy(
            { if (it.localState != null) 1 else 0 },
            { it.seqNum },
        ),
    )
}

/** The headless conversation controller. Create through [SubizaSession.conversation]. */
class SubizaConversationController internal constructor(
    private val session: SubizaSession,
    initialConversationId: String?,
    private val followSession: Boolean,
    seedMessages: List<SubizaMessage>?,
    private val pollIntervalMs: Long,
    private val scope: CoroutineScope,
) {
    private val _state = MutableStateFlow(SubizaConversationState())

    /** State as an observable flow — collect in Compose, view models, anywhere. */
    val state: StateFlow<SubizaConversationState> = _state

    private val destroyed = AtomicBoolean(false)
    private var typingIdleJob: Job? = null
    private var typingExpiryJob: Job? = null
    private var pollJob: Job? = null

    @Volatile
    private var isTypingSent = false

    @Volatile
    private var lastReadSeqSent: Long = 0
    private val localCounter = AtomicLong(0)

    /** Original send inputs are kept per echo so retries reproduce attachments exactly. */
    private val pendingInputs = mutableMapOf<String, PendingInput>()

    // Sends are serialized through a channel consumer (PROTOCOL.md §6.4.2):
    // before the first conversation exists, two concurrent sends would
    // otherwise both POST without a conversationId and create two conversations.
    private val pinnedNull = !followSession && initialConversationId == null
    private val sendQueue = Channel<QueuedSend>(Channel.UNLIMITED)
    private val sendConsumer: Job

    private var eventCollector: Job? = null

    init {
        val realtime = session.realtime()
        val infoAtCreation = if (followSession) session.info else null
        val initialSeed = seedMessages
            ?: infoAtCreation?.takeIf { it.conversationId != null }?.messages
        patchState(
            SubizaConversationState(
                conversationId = if (followSession) infoAtCreation?.conversationId else initialConversationId,
                messages = initialSeed?.let { mergeMessages(emptyList(), it) } ?: emptyList(),
                connected = realtime.connected,
                supportOnline = session.info?.supportOnline ?: false,
            ),
        )

        eventCollector = scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) {
            realtime.events.collect { event -> handleRealtimeEvent(event) }
        }
        realtime.start()

        if (followSession && infoAtCreation == null) {
            // Created before connect() finished: wait for the session, then bind
            // its conversation and seed atomically (PROTOCOL.md §6.2).
            patch { it.copy(status = "loading") }
            scope.launch {
                try {
                    val info = session.connect()
                    if (destroyed.get()) return@launch
                    if (info != null) {
                        patch {
                            it.copy(
                                conversationId = info.conversationId,
                                // Union, not replacement: live frames may already
                                // have delivered messages while the bind was in flight.
                                messages = if (info.conversationId != null) {
                                    mergeMessages(it.messages, info.messages)
                                } else {
                                    it.messages
                                },
                                supportOnline = info.supportOnline,
                            )
                        }
                    }
                    initializeLoaded()
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    if (!destroyed.get()) {
                        patch { it.copy(status = "error", error = error.message ?: error.toString()) }
                    }
                }
            }
        } else {
            initializeLoaded()
        }
        syncPolling()
        session.trackController(this)

        sendConsumer = scope.launch {
            for (queued in sendQueue) {
                try {
                    performSend(queued.localId)
                } finally {
                    queued.completion.complete(Unit)
                }
            }
        }
    }

    private fun patchState(next: SubizaConversationState) {
        _state.value = next
    }

    private fun patch(transform: (SubizaConversationState) -> SubizaConversationState) {
        _state.update(transform)
        syncPolling()
    }

    /** Force a REST refresh of the message list. */
    suspend fun refresh() {
        val conversationId = _state.value.conversationId ?: return
        if (destroyed.get()) return
        try {
            val result = session.listMessages(conversationId)
            if (destroyed.get()) return
            val maxSeq = result.maxOfOrNull { it.seqNum } ?: 0
            if (maxSeq > 0) session.realtime().advanceLastSeq(maxSeq)
            patch {
                it.copy(
                    messages = mergeMessages(it.messages, result),
                    status = "ready",
                    error = null,
                )
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (destroyed.get()) return
            patch {
                it.copy(
                    status = if (it.status == "idle" || it.status == "loading") "error" else it.status,
                    error = error.message ?: error.toString(),
                )
            }
        }
    }

    private fun handleAgentRead(seqNum: Long, readAt: String) {
        patch { state ->
            state.copy(
                messages = state.messages.map { item ->
                    if (item.actorType == SubizaActorType.CONTACT && item.localState == null && item.seqNum <= seqNum) {
                        item.copy(
                            message = item.message.copy(
                                deliveryStatus = SubizaDeliveryStatus.READ,
                                readAt = readAt,
                            ),
                        )
                    } else {
                        item
                    }
                },
            )
        }
    }

    private fun clearTypingActors() {
        typingExpiryJob?.cancel()
        typingExpiryJob = null
        if (_state.value.typingActors.isNotEmpty()) {
            patch { it.copy(typingActors = emptyList()) }
        }
    }

    // Live frames drive every incremental state transition; REST is only for
    // initial load and gap recovery.
    private fun handleRealtimeEvent(event: SubizaRealtimeEvent) {
        if (destroyed.get()) return
        val conversationId = _state.value.conversationId
        when (event) {
            is SubizaRealtimeEvent.Connection -> patch { it.copy(connected = event.connected) }
            is SubizaRealtimeEvent.MessageCreated -> {
                val message = event.message
                if (if (conversationId != null) message.conversationId != conversationId else pinnedNull) return
                patch {
                    it.copy(
                        messages = mergeMessages(it.messages, listOf(message)),
                        conversationId = it.conversationId ?: message.conversationId,
                    )
                }
                // An agent message means they stopped typing; contact messages don't echo.
                if (message.actorType == SubizaActorType.AGENT || message.actorType == SubizaActorType.AI_AGENT) {
                    clearTypingActors()
                }
            }
            is SubizaRealtimeEvent.SyncBatch -> {
                if (pinnedNull && conversationId == null) return
                val scoped = if (conversationId != null) {
                    event.events.filter { item -> item.conversationId == conversationId }
                } else {
                    event.events
                }
                if (scoped.isEmpty()) return
                patch { it.copy(messages = mergeMessages(it.messages, scoped)) }
            }
            is SubizaRealtimeEvent.SyncRequired -> scope.launch { refresh() }.let { }
            is SubizaRealtimeEvent.Typing -> {
                if (if (conversationId != null) event.conversationId != conversationId else pinnedNull) return
                val agents = event.typers.filter { t -> t.actorType == "agent" }
                patch { it.copy(typingActors = agents) }
                // Server-side typing TTL is ~6s; the safety timer covers lost frames.
                typingExpiryJob?.cancel()
                typingExpiryJob = scope.launch {
                    delay(TYPING_ACTOR_EXPIRY_MS)
                    patch { it.copy(typingActors = emptyList()) }
                }
            }
            is SubizaRealtimeEvent.MessageRead -> {
                if (event.readerType != "agent") return
                if (if (conversationId != null) event.conversationId != conversationId else pinnedNull) return
                handleAgentRead(event.seqNum, event.readAt)
            }
            is SubizaRealtimeEvent.SupportPresence -> {
                patch { it.copy(supportOnline = event.online) }
                if (!event.online) clearTypingActors()
            }
            is SubizaRealtimeEvent.Error -> Unit
        }
    }

    // Polling fallback: active only while the socket reports disconnected (§6.6).
    @Synchronized
    private fun syncPolling() {
        val shouldPoll = !_state.value.connected && _state.value.conversationId != null && !destroyed.get()
        if (shouldPoll && (pollJob == null || pollJob?.isActive != true)) {
            pollJob = scope.launch {
                while (isActive) {
                    delay(pollIntervalMs)
                    refresh()
                }
            }
        } else if (!shouldPoll) {
            pollJob?.cancel()
            pollJob = null
        }
    }

    // Initial load: seeds skip the fetch; without a conversation there is nothing to load.
    private fun initializeLoaded() {
        when {
            _state.value.messages.isNotEmpty() -> patch { it.copy(status = "ready", error = null) }
            _state.value.conversationId != null -> {
                patch { it.copy(status = "loading") }
                scope.launch { refresh() }
            }
            else -> patch { it.copy(status = "ready") }
        }
    }

    private suspend fun performSend(localId: String) {
        val input = synchronized(pendingInputs) { pendingInputs[localId] }
        if (input == null) {
            patch { state ->
                val stillPending = state.messages.any { it.localState == "pending" }
                if (state.sending == stillPending) state else state.copy(sending = stillPending)
            }
            return
        }
        try {
            val result = session.sendMessage(
                conversationId = _state.value.conversationId,
                bodyMarkdown = input.bodyMarkdown,
                attachmentIds = input.attachmentIds,
                replyToEventId = input.replyToEventId,
            )
            if (destroyed.get()) return
            // Replace the local echo with the server-confirmed message.
            synchronized(pendingInputs) { pendingInputs.remove(localId) }
            patch {
                val withoutEcho = it.messages.filter { m -> m.localId != localId }
                val nextMessages = mergeMessages(withoutEcho, listOf(result.message))
                it.copy(
                    messages = nextMessages,
                    conversationId = result.conversationId,
                    sending = nextMessages.any { m -> m.localState == "pending" },
                )
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (destroyed.get()) return
            patch {
                val nextMessages = it.messages.map { m ->
                    if (m.localId == localId) m.copy(localState = "failed") else m
                }
                it.copy(
                    messages = nextMessages,
                    sending = nextMessages.any { m -> m.localState == "pending" },
                    error = error.message ?: error.toString(),
                )
            }
        }
    }

    /** Optimistically appends the message, then confirms or marks it failed. */
    suspend fun send(
        bodyMarkdown: String,
        attachmentIds: List<String>? = null,
        replyToEventId: String? = null,
    ) {
        if (destroyed.get()) return
        val trimmed = bodyMarkdown.trim()
        if (trimmed.isEmpty() && attachmentIds.isNullOrEmpty()) return
        val localId = "local-${System.currentTimeMillis()}-${localCounter.incrementAndGet()}"
        val echo = SubizaControllerMessage(
            message = SubizaMessage(
                id = localId,
                conversationId = _state.value.conversationId ?: "",
                // Local echoes sort after confirmed messages regardless of seq —
                // a stable huge seq keeps insertion order stable.
                seqNum = Long.MAX_VALUE / 2,
                actorType = SubizaActorType.CONTACT,
                actorName = null,
                eventType = "message",
                bodyMarkdown = trimmed.ifEmpty { "(attachment)" },
                attachments = emptyList(),
                replyToEventId = null,
                deliveryStatus = null,
                deliveredAt = null,
                readAt = null,
                createdAt = currentUtcIso8601(),
            ),
            localState = "pending",
            localId = localId,
        )
        patch {
            it.copy(
                messages = it.messages + echo,
                sending = true,
                error = null,
            )
        }
        synchronized(pendingInputs) {
            pendingInputs[localId] = PendingInput(
                bodyMarkdown = trimmed,
                attachmentIds = attachmentIds,
                replyToEventId = replyToEventId,
            )
        }
        // A completed send implies the user stopped typing.
        setTyping(false)
        val queued = QueuedSend(localId)
        sendQueue.send(queued)
        queued.completion.await()
    }

    /** Remove a failed local echo, e.g. when the user discards it. */
    fun discardLocal(localId: String) {
        synchronized(pendingInputs) { pendingInputs.remove(localId) }
        patch {
            val nextMessages = it.messages.filter { m -> m.localId != localId }
            it.copy(
                messages = nextMessages,
                sending = nextMessages.any { m -> m.localState == "pending" },
            )
        }
    }

    /** Re-sends a failed local echo. */
    suspend fun retryLocal(localId: String) {
        val echo = _state.value.messages.firstOrNull { it.localId == localId && it.localState == "failed" }
            ?: return
        val targetId = echo.localId ?: return
        patch {
            it.copy(
                messages = it.messages.map { m ->
                    if (m.localId == localId) m.copy(localState = "pending") else m
                },
                sending = true,
                error = null,
            )
        }
        val queued = QueuedSend(targetId)
        sendQueue.send(queued)
        queued.completion.await()
    }

    /**
     * Typing notification with protocol-correct timing baked in (§6.5): calling
     * with `true` sends immediately (edge-triggered) and arms a 3s idle timer
     * that sends `false`.
     */
    fun setTyping(isTyping: Boolean) {
        val conversationId = _state.value.conversationId ?: return
        if (destroyed.get()) return
        typingIdleJob?.cancel()
        typingIdleJob = null
        if (isTyping) {
            if (!isTypingSent) {
                isTypingSent = true
                session.realtime().sendTyping(conversationId, true)
            }
            // Reference behavior: silence for 3s means "stopped typing".
            typingIdleJob = scope.launch {
                delay(TYPING_IDLE_MS)
                isTypingSent = false
                session.realtime().sendTyping(conversationId, false)
            }
        } else if (isTypingSent) {
            isTypingSent = false
            session.realtime().sendTyping(conversationId, false)
        }
    }

    /**
     * Sends a read receipt for the newest support message if one is due (§6.7).
     * UIs call this when the conversation becomes visible and when new support
     * messages arrive while visible. Deduped internally.
     */
    fun markRead() {
        val conversationId = _state.value.conversationId ?: return
        if (destroyed.get()) return
        // Read position is defined by the newest support-authored message.
        val maxSupportSeq = _state.value.messages
            .filter { it.localState == null && it.actorType != SubizaActorType.CONTACT }
            .maxOfOrNull { it.seqNum } ?: 0
        if (maxSupportSeq <= 0 || maxSupportSeq <= lastReadSeqSent) return
        if (session.realtime().sendReadReceipt(conversationId, maxSupportSeq)) {
            lastReadSeqSent = maxSupportSeq
        }
    }

    /** Tears the controller down. Never throws (§6.9). */
    fun destroy() {
        if (!destroyed.compareAndSet(false, true)) return
        typingIdleJob?.cancel()
        typingExpiryJob?.cancel()
        pollJob?.cancel()
        eventCollector?.cancel()
        sendConsumer.cancel()
        sendQueue.close()
        session.untrackController(this)
    }
}
