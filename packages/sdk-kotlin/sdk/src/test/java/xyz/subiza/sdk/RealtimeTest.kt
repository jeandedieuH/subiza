package xyz.subiza.sdk

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.json.JSONObject
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Collects realtime events into a list; tests then await predicates on it. */
private class EventLog(flow: SharedFlow<SubizaRealtimeEvent>, @Suppress("unused") scope: CoroutineScope) {
    val events = mutableListOf<SubizaRealtimeEvent>()
    // Dispatchers.IO, never the test scope: runBlocking's event loop is blocked
    // by the harness busy-waits, so a collector inheriting it subscribes too
    // late and misses replay-0 emissions.
    private val job = CoroutineScope(Dispatchers.IO).launch {
        flow.collect { event -> synchronized(events) { events.add(event) } }
    }

    suspend fun awaitEvent(timeoutMs: Long = 5_000, predicate: (SubizaRealtimeEvent) -> Boolean): SubizaRealtimeEvent {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (true) {
            synchronized(events) {
                events.firstOrNull(predicate)?.let { return it }
            }
            if (System.currentTimeMillis() > deadline) {
                throw AssertionError("timed out waiting for event; got ${synchronized(events) { events.map { it::class.simpleName } }}")
            }
            delay(10)
        }
    }

    fun cancel() {
        job.cancel()
    }
}

class RealtimeTest {
    private lateinit var server: FixtureServer
    private lateinit var scope: CoroutineScope

    @BeforeTest
    fun setUp() {
        server = FixtureServer()
        server.useStandardFixtures()
        server.start()
        scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    }

    @AfterTest
    fun tearDown() {
        scope.cancel()
        server.close()
    }

    private fun directConnection(
        initialLastSeq: Long = 12,
        onAuthFailure: (() -> Unit)? = null,
        pingIntervalMs: Long = 25_000,
        baseBackoffMs: Long = 50,
    ): SubizaRealtimeConnection = SubizaRealtimeConnection(
        apiUrl = server.baseUrl,
        client = OkHttpClient(),
        getToken = { mintToken() },
        initialLastSeq = initialLastSeq,
        onAuthFailure = onAuthFailure,
        pingIntervalMs = pingIntervalMs,
        baseBackoffMs = baseBackoffMs,
    )

    @Test
    fun `connects lazily and sends sync with the initial lastSeq`() = runBlocking {
        val connection = directConnection()
        assertTrue(server.sockets.isEmpty(), "constructing must not open sockets")

        val log = EventLog(connection.events, this)
        connection.start()
        val socket = server.awaitSocket()

        socket.awaitFrames(1)
        val syncFrame = JSONObject(socket.received.first())
        assertEquals("sync", syncFrame.getString("type"))
        assertEquals(12, syncFrame.getLong("lastSeq"))

        val connected = log.awaitEvent { it is SubizaRealtimeEvent.Connection && it.connected }
        assertTrue(connected is SubizaRealtimeEvent.Connection)
        log.cancel()
        connection.close()
    }

    @Test
    fun `timeline event created delivers typed message and advances lastSeq`() = runBlocking {
        val connection = directConnection()
        val log = EventLog(connection.events, this)
        connection.start()
        val socket = server.awaitSocket()

        val message = loadFixtureObject("send-message-response.json").getJSONObject("message")
        socket.send(JSONObject().put("type", "timeline.event.created").put("message", message))

        val event = log.awaitEvent { it is SubizaRealtimeEvent.MessageCreated } as SubizaRealtimeEvent.MessageCreated
        assertEquals("evt_0191e9b57c007aa0800000000000301", event.message.id)
        assertEquals(13, event.message.seqNum)
        assertEquals(13, connection.lastSeq)
        log.cancel()
        connection.close()
    }

    @Test
    fun `presence and read frames map to typed events`() = runBlocking {
        val connection = directConnection()
        val log = EventLog(connection.events, this)
        connection.start()
        val socket = server.awaitSocket()

        socket.send(
            JSONObject()
                .put("type", "presence.typing")
                .put("conversationId", "conv_1")
                .put(
                    "typers",
                    org.json.JSONArray().put(
                        JSONObject()
                            .put("actorType", "agent")
                            .put("userId", "u_1")
                            .put("name", "Aline")
                            .put("startedAt", "2026-01-05T10:03:00Z"),
                    ),
                ),
        )
        socket.send(
            JSONObject()
                .put("type", "message.read")
                .put("conversationId", "conv_1")
                .put("seqNum", 12)
                .put("readerType", "agent")
                .put("readAt", "2026-01-05T10:04:00Z"),
        )
        socket.send(JSONObject().put("type", "presence.support").put("online", true).put("onlineAgents", 2))

        val typing = log.awaitEvent { it is SubizaRealtimeEvent.Typing } as SubizaRealtimeEvent.Typing
        assertEquals("Aline", typing.typers.single().name)
        val read = log.awaitEvent { it is SubizaRealtimeEvent.MessageRead } as SubizaRealtimeEvent.MessageRead
        assertEquals("agent", read.readerType)
        assertEquals(12, read.seqNum)
        val presence = log.awaitEvent { it is SubizaRealtimeEvent.SupportPresence } as SubizaRealtimeEvent.SupportPresence
        assertTrue(presence.online)
        assertEquals(2, presence.onlineAgents)
        log.cancel()
        connection.close()
    }

    @Test
    fun `sends ping frames at the configured interval`() = runBlocking {
        val connection = directConnection(pingIntervalMs = 200)
        connection.start()
        val socket = server.awaitSocket()

        // sync + at least one ping within a couple of seconds.
        socket.awaitFrames(2, timeoutMs = 2_000)
        val types = socket.receivedJson().map { it.getString("type") }
        assertTrue("ping" in types, "expected a ping frame in $types")
        connection.close()
    }

    @Test
    fun `close code 1008 reports auth failure`() = runBlocking {
        var authFailures = 0
        val connection = directConnection(onAuthFailure = { authFailures += 1 })
        connection.start()
        val socket = server.awaitSocket()

        socket.closeWith(1008)

        val deadline = System.currentTimeMillis() + 3_000
        while (authFailures == 0 && System.currentTimeMillis() < deadline) {
            delay(10)
        }
        assertEquals(1, authFailures)
        connection.close()
    }

    @Test
    fun `reconnects after an abnormal close`() = runBlocking {
        val connection = directConnection()
        connection.start()
        server.awaitSocket().closeWith(1011)

        server.awaitSocketCount(2)
        assertTrue(server.sockets.size >= 2, "client must reconnect")
        connection.close()
    }

    @Test
    fun `close is permanent — no reconnect`() = runBlocking {
        val connection = directConnection()
        connection.start()
        server.awaitSocket()
        connection.close()

        val countAfterClose = server.sockets.size
        delay(700)
        assertEquals(countAfterClose, server.sockets.size)
    }

    @Test
    fun `sendTyping and sendReadReceipt emit protocol frames`() = runBlocking {
        val connection = directConnection()
        connection.start()
        val socket = server.awaitSocket()
        socket.awaitFrames(1) // consume sync

        connection.sendTyping("conv_1", true)
        connection.sendReadReceipt("conv_1", 14)

        socket.awaitFrames(3) // sync + typing + read
        val frames = socket.receivedJson()
        val typing = frames.first { it.getString("type") == "presence.typing" }
        assertEquals("conv_1", typing.getString("conversationId"))
        assertTrue(typing.getBoolean("isTyping"))
        val read = frames.first { it.getString("type") == "message.read" }
        assertEquals(14, read.getLong("seqNum"))
        connection.close()
    }
}
