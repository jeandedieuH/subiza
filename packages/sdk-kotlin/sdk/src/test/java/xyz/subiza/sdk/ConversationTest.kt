package xyz.subiza.sdk

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Records every emitted state; awaitWhere scans history so transient states can't be missed. */
private class StateWatch(controller: SubizaConversationController, @Suppress("unused") scope: CoroutineScope) {
    val states = mutableListOf<SubizaConversationState>()
    // Dispatchers.IO for the same reason as the realtime suite: subscriptions
    // must be live before network round-trips complete.
    private val job = CoroutineScope(Dispatchers.IO).launch {
        controller.state.collect { state -> synchronized(states) { states.add(state) } }
    }

    val latest: SubizaConversationState
        get() = synchronized(states) {
            states.lastOrNull() ?: throw AssertionError("no states recorded yet")
        }

    suspend fun awaitWhere(
        predicate: (SubizaConversationState) -> Boolean,
        timeoutMs: Long = 5_000,
        description: String = "",
    ): SubizaConversationState {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (true) {
            synchronized(states) {
                states.firstOrNull(predicate)?.let { return it }
            }
            if (System.currentTimeMillis() > deadline) {
                val s = latest
                throw AssertionError(
                    "timed out waiting for state ($description); " +
                        "status=${s.status} messages=${s.messages.size} error=${s.error}",
                )
            }
            delay(10)
        }
    }

    fun cancel() {
        job.cancel()
    }
}

class ConversationTest {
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

    private fun selfService(): SubizaSession = SubizaSession.selfService(
        apiUrl = server.baseUrl,
        workspaceId = "ws_example",
    )

    @Test
    fun `follow mode binds the init conversation and seeds its messages`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)

        val ready = watch.awaitWhere({ it.status == "ready" }, description = "ready state after lazy bind")

        assertEquals("conv_0191e9b57c007aa0800000000000100", ready.conversationId)
        assertEquals(3, ready.messages.size, "init seed must populate without a REST fetch")
        assertEquals(listOf(10L, 11L, 12L), ready.messages.map { it.seqNum })
        assertTrue(ready.supportOnline)
        assertTrue(
            server.requests.none { it.path?.contains("/messages") == true },
            "seeded controller must not refetch over REST",
        )
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `send optimistically echoes then replaces with the server message`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })

        val sendDeferred = scope.async { controller.send(bodyMarkdown = "Thanks for your help!") }

        val withEcho = watch.awaitWhere(
            { s -> s.messages.any { it.localState == "pending" } },
            description = "pending echo before server confirmation",
        )
        val echo = withEcho.messages.last { it.localState == "pending" }
        assertEquals(SubizaActorType.CONTACT, echo.actorType)
        assertEquals("Thanks for your help!", echo.bodyMarkdown)
        assertEquals(4, withEcho.messages.size)

        sendDeferred.await()
        val settled = watch.awaitWhere(
            { s -> s.messages.any { it.id == "evt_0191e9b57c007aa0800000000000301" } },
            description = "server-confirmed message replacing the echo",
        )
        assertTrue(
            settled.messages.none { it.localState != null },
            "the pending echo must be replaced, not merged alongside",
        )
        assertFalse(settled.sending)
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `failed send marks the echo failed and retryLocal re-sends it`() = runBlocking {
        server.script(
            "POST",
            "/api/v1/widget/messages",
            listOf(
                "{\"error\":\"server exploded\"}" to 500,
                loadFixture("send-message-response.json") to 201,
            ),
        )
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })

        controller.send(bodyMarkdown = "first attempt fails")
        val failed = watch.awaitWhere(
            { s -> s.messages.any { it.localState == "failed" } },
            description = "failed echo",
        )
        val failedEcho = failed.messages.first { it.localState == "failed" }
        assertNotNull(failedEcho.localId)

        controller.retryLocal(failedEcho.localId!!)
        val recovered = watch.awaitWhere(
            { s -> s.messages.any { it.id == "evt_0191e9b57c007aa0800000000000301" } },
            description = "retry confirmed by server",
        )
        assertTrue(recovered.messages.none { it.localState != null })
        val sends = server.requests.count { it.path == "/api/v1/widget/messages" }
        assertEquals(2, sends, "exactly one original attempt plus one retry")
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `discardLocal removes a failed echo`() = runBlocking {
        server.script(
            "POST",
            "/api/v1/widget/messages",
            listOf("{\"error\":\"server exploded\"}" to 500),
        )
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })

        controller.send(bodyMarkdown = "will fail")
        val failed = watch.awaitWhere({ s -> s.messages.any { it.localState == "failed" } })
        val echo = failed.messages.first { it.localState == "failed" }

        controller.discardLocal(echo.localId!!)
        // Verify the live controller state directly (and wait for StateFlow propagation),
        // rather than scanning pre-send history.
        assertEquals(3, controller.state.value.messages.size, "discard must restore the pre-send list")
        assertTrue(controller.state.value.messages.none { it.localState != null })
        assertFalse(controller.state.value.sending)
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `outbound typing sends immediate true frame then idle false after 3s`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()
        socket.awaitFrames(1) // consume sync

        controller.setTyping(true)

        val deadline = System.currentTimeMillis() + 5_000
        var sawStart = false
        var sawStop = false
        while (!sawStop && System.currentTimeMillis() < deadline) {
            for (frame in socket.receivedJson()) {
                if (frame.getString("type") == "presence.typing") {
                    if (frame.getBoolean("isTyping")) sawStart = true else sawStop = true
                }
            }
            delay(25)
        }
        assertTrue(sawStart, "setTyping(true) must send immediately")
        assertTrue(sawStop, "the 3s idle timer must send isTyping=false")
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `inbound typing populates actors and an agent message clears them`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()

        socket.send(
            JSONObject()
                .put("type", "presence.typing")
                .put("conversationId", "conv_0191e9b57c007aa0800000000000100")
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

        val withTyping = watch.awaitWhere(
            { it.typingActors.isNotEmpty() },
            description = "typing actor visible",
        )
        assertEquals("Aline", withTyping.typingActors.single().name)

        // An agent message in the conversation clears the typing indicator.
        val agentMessage = JSONObject()
            .put("id", "evt_agent_clears_typing")
            .put("conversationId", "conv_0191e9b57c007aa0800000000000100")
            .put("seqNum", 13)
            .put("actorType", "agent")
            .put("actorName", "Aline")
            .put("bodyMarkdown", "hello!")
            .put("attachments", org.json.JSONArray())
            .put("createdAt", "2026-01-05T10:03:30Z")
        socket.send(JSONObject().put("type", "timeline.event.created").put("message", agentMessage))

        watch.awaitWhere(
            { it.messages.any { m -> m.id == "evt_agent_clears_typing" } },
            description = "agent message merged",
        )
        val cleared = watch.awaitWhere(
            { it.typingActors.isEmpty() && it.messages.any { m -> m.id == "evt_agent_clears_typing" } },
            description = "typing cleared after agent message",
        )
        assertTrue(cleared.typingActors.isEmpty())
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `markRead sends one deduped receipt for the newest support message`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()
        socket.awaitFrames(1) // consume sync

        // Push a new agent message so the read position advances past the seed.
        val message = JSONObject(loadFixture("send-message-response.json")).getJSONObject("message")
        message.put("id", "evt_agent_new")
        message.put("seqNum", 14)
        message.put("actorType", "agent")
        socket.send(JSONObject().put("type", "timeline.event.created").put("message", message))
        watch.awaitWhere(
            { st -> st.messages.any { it.id == "evt_agent_new" } },
            description = "agent message merged",
        )

        controller.markRead()
        controller.markRead() // second call must be deduped

        val deadline = System.currentTimeMillis() + 3_000
        var readFrames = listOf<JSONObject>()
        while (System.currentTimeMillis() < deadline) {
            readFrames = socket.receivedJson().filter { it.getString("type") == "message.read" }
            if (readFrames.isNotEmpty()) break
            delay(25)
        }
        assertEquals(1, readFrames.size, "exactly one read receipt must go out")
        assertEquals(14, readFrames.single().getLong("seqNum"), "receipt covers the newest support message")
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `agent read frames mark contact messages as read`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()

        socket.send(
            JSONObject()
                .put("type", "message.read")
                .put("conversationId", "conv_0191e9b57c007aa0800000000000100")
                .put("seqNum", 12)
                .put("readerType", "agent")
                .put("readAt", "2026-01-05T10:04:00Z"),
        )

        val read = watch.awaitWhere(
            { st ->
                st.messages.any {
                    it.seqNum == 12L && it.deliveryStatus == SubizaDeliveryStatus.READ
                }
            },
            description = "contact message marked read",
        )
        val seq12 = read.messages.first { it.seqNum == 12L }
        assertEquals("2026-01-05T10:04:00Z", seq12.readAt)
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `polling fallback refreshes while the socket is disconnected`() = runBlocking {
        server.refuseWebSockets = true
        val session = selfService()
        val controller = session.conversation(pollIntervalMs = 200)
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" }, description = "ready despite refused socket")

        server.awaitRequests("/messages", count = 2, timeoutMs = 5_000)
        assertTrue(
            server.requests.count { it.path?.contains("/messages") == true } >= 2,
            "disconnected controller must poll REST",
        )
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `live frames for other conversations are ignored when pinned`() = runBlocking {
        val session = selfService()
        val controller = session.conversation(conversationId = "conv_0191e9b57c007aa0800000000000100")
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()

        val otherMessage = JSONObject()
            .put("id", "evt_other_conversation")
            .put("conversationId", "conv_somebody_else")
            .put("seqNum", 99)
            .put("actorType", "contact")
            .put("bodyMarkdown", "not for us")
            .put("attachments", org.json.JSONArray())
            .put("createdAt", "2026-01-05T10:05:00Z")
        socket.send(JSONObject().put("type", "timeline.event.created").put("message", otherMessage))

        // Give the frame time to be (mis)handled, then assert nothing changed.
        delay(500)
        assertTrue(
            watch.latest.messages.none { it.id == "evt_other_conversation" },
            "frames for other conversations must be ignored",
        )
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `sync required triggers a REST refresh`() = runBlocking {
        val session = selfService()
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })
        val socket = server.awaitSocket()

        socket.send(JSONObject().put("type", "sync.required").put("reason", "test"))

        server.awaitRequests("/messages", timeoutMs = 5_000)
        assertTrue(
            server.requests.any { it.path?.contains("/messages") == true },
            "sync.required must trigger a REST refresh",
        )
        watch.cancel()
        controller.destroy()
        session.destroy()
    }

    @Test
    fun `send awaits network completion and destroy preserves host OkHttpClient`() = runBlocking {
        val hostClient = okhttp3.OkHttpClient()
        val session = SubizaSession.selfService(
            apiUrl = server.baseUrl,
            workspaceId = "ws_example",
            okHttpClient = hostClient,
        )
        val controller = session.conversation()
        val watch = StateWatch(controller, scope)
        watch.awaitWhere({ it.status == "ready" })

        controller.send(bodyMarkdown = "Thanks for your help!")
        // Because send() awaits completion, the confirmed server message is already in state.
        assertTrue(
            controller.state.value.messages.any { it.id == "evt_0191e9b57c007aa0800000000000301" },
        )
        assertFalse(controller.state.value.sending)

        watch.cancel()
        controller.destroy()
        session.destroy()
        assertFalse(
            hostClient.dispatcher.executorService.isShutdown,
            "session.destroy() must never shut down a host-provided OkHttpClient",
        )
        hostClient.dispatcher.executorService.shutdown()
    }
}
