package xyz.subiza.sdk

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SessionTest {
    private lateinit var server: FixtureServer

    @BeforeTest
    fun setUp() {
        server = FixtureServer()
        server.useStandardFixtures()
        server.start()
    }

    @AfterTest
    fun tearDown() {
        server.close()
    }

    private fun selfService(
        storage: SubizaStorageAdapter? = null,
        identity: SubizaIdentity? = null,
    ): SubizaSession = SubizaSession.selfService(
        apiUrl = server.baseUrl,
        workspaceId = "ws_example",
        identity = identity,
        storage = storage,
    )

    @Test
    fun `connect sends correct init shape and parses session info`() = runBlocking {
        val session = selfService()
        try {
            val info = assertNotNull(session.connect())

            assertEquals("cnt_0191e9b57c007aa0800000000000001", info.contactId)
            assertEquals("conv_0191e9b57c007aa0800000000000100", info.conversationId)
            assertTrue(info.merged)
            assertTrue(info.supportOnline)
            assertEquals(12, info.lastSeq)
            assertEquals("Fixture Co", info.branding.workspaceName)
            assertEquals("#1D4ED8", info.branding.brandColor)
            assertEquals(3, info.messages.size)
            assertEquals(SubizaActorType.AGENT, info.messages[1].actorType)
            assertEquals("Aline", info.messages[1].actorName)
            assertEquals(SubizaDeliveryStatus.READ, info.messages[0].deliveryStatus)

            val init = server.requests.single { it.path == "/api/v1/widget/init" }
            assertEquals("POST", init.method)
            val body = JSONObject(init.body.readUtf8())
            assertEquals("ws_example", body.getString("workspaceId"))
            assertFalse(body.has("anonymousToken"), "first visit must not send an anonymousToken")
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `persists anonymousToken and reuses it on the next session`() = runBlocking {
        val storage = MemoryStorage()

        val first = selfService(storage = storage)
        first.connect()
        first.destroy()

        val second = selfService(storage = storage)
        try {
            second.connect()
            val inits = server.requests.filter { it.path == "/api/v1/widget/init" }
            assertEquals(2, inits.size)
            val secondBody = JSONObject(inits[1].body.readUtf8())
            assertEquals("anon_8f42ac19d3e24f10a1b2c3d4e5f60718", secondBody.getString("anonymousToken"))
        } finally {
            second.destroy()
        }
    }

    @Test
    fun `sends identity fields when provided`() = runBlocking {
        val session = selfService(
            identity = SubizaIdentity(userId = "user_42", userHash = "deadbeef", name = "Jean", email = "jean@example.com"),
        )
        try {
            session.connect()
            val init = server.requests.single { it.path == "/api/v1/widget/init" }
            val body = JSONObject(init.body.readUtf8())
            assertEquals("user_42", body.getString("userId"))
            assertEquals("deadbeef", body.getString("userHash"))
            assertEquals("Jean", body.getString("name"))
            assertEquals("jean@example.com", body.getString("email"))
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `carries the session token as a bearer token`() = runBlocking {
        val session = selfService()
        try {
            session.listConversations()
            val request = server.requests.single { it.path == "/api/v1/client/conversations" }
            assertTrue(request.getHeader("Authorization")?.startsWith("Bearer sw1.") == true)
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `unexpected 401 forces renewal and retries exactly once`() = runBlocking {
        server.script(
            "GET",
            "/api/v1/client/conversations",
            listOf(
                loadFixture("error-401.json") to 401,
                loadFixture("conversations-list.json") to 200,
            ),
        )
        val session = selfService()
        try {
            val conversations = session.listConversations()

            assertTrue(conversations.isNotEmpty())
            val inits = server.requests.count { it.path == "/api/v1/widget/init" }
            assertEquals(2, inits, "the 401 must trigger exactly one token renewal")
            val fetches = server.requests.count { it.path == "/api/v1/client/conversations" }
            assertEquals(2, fetches, "the failed request must be retried exactly once")
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `repeated 401 surfaces the api error`() = runBlocking {
        server.script(
            "GET",
            "/api/v1/client/conversations",
            listOf(
                loadFixture("error-401.json") to 401,
                loadFixture("error-401.json") to 401,
            ),
        )
        val session = selfService()
        try {
            val error = assertFailsWith<SubizaApiError> { session.listConversations() }
            assertEquals(401, error.status)
            // 1 init + 1 renewal + 2 attempts — no infinite retry loop.
            val fetches = server.requests.count { it.path == "/api/v1/client/conversations" }
            assertEquals(2, fetches)
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `listConversations parses the fixture`() = runBlocking {
        val session = selfService()
        try {
            val conversations = session.listConversations()
            assertTrue(conversations.isNotEmpty())
            assertTrue(conversations.first().id.startsWith("conv_"))
            assertNotNull(conversations.first().lastEventPreview)
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `listMessages parses the fixture`() = runBlocking {
        val session = selfService()
        try {
            val messages = session.listMessages("conv_0191e9b57c007aa0800000000000100")
            assertEquals(3, messages.size)
            assertEquals(listOf(10L, 11L, 12L), messages.map { it.seqNum })
            assertEquals("Aline", messages[1].actorName)
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `sendMessage posts correct body and parses result`() = runBlocking {
        val session = selfService()
        try {
            val result = session.sendMessage(
                conversationId = "conv_0191e9b57c007aa0800000000000100",
                bodyMarkdown = "Thanks for your help!",
            )

            assertEquals("conv_0191e9b57c007aa0800000000000100", result.conversationId)
            assertEquals(13, result.message.seqNum)
            assertEquals(SubizaActorType.CONTACT, result.message.actorType)
            assertEquals(SubizaDeliveryStatus.SENT, result.message.deliveryStatus)

            val request = server.requests.single { it.path == "/api/v1/widget/messages" }
            val body = JSONObject(request.body.readUtf8())
            assertEquals("Thanks for your help!", body.getString("bodyMarkdown"))
            assertEquals("conv_0191e9b57c007aa0800000000000100", body.getString("conversationId"))
            assertFalse(body.has("subject"), "absent optionals must not be serialized")
            assertFalse(body.has("attachmentIds"), "absent optionals must not be serialized")
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `uploadAttachment sends multipart with filename`() = runBlocking {
        val session = selfService()
        try {
            val upload = SubizaAttachmentUpload.fromBytes(
                bytes = byteArrayOf(1, 2, 3, 4, 5),
                filename = "photo.jpg",
                mimeType = "image/jpeg",
            )
            val attachment = session.uploadAttachment(upload)

            assertTrue(attachment.id.isNotEmpty())

            val request = server.requests.single { it.path == "/api/v1/widget/attachments" }
            val contentType = request.getHeader("Content-Type") ?: ""
            assertTrue(contentType.startsWith("multipart/form-data"), "content type: $contentType")
            val text = request.body.readUtf8()
            assertTrue(text.contains("filename=\"photo.jpg\""), "multipart must carry the filename")
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `registerPushDevice posts device info`() = runBlocking {
        val session = selfService()
        try {
            val registered = session.registerPushDevice(
                platform = "android",
                pushToken = "fcm-token-123",
                appVersion = "1.2.3",
            )
            assertTrue(registered)
            val request = server.requests.single { it.path == "/api/v1/widget/mobile/devices" }
            val body = JSONObject(request.body.readUtf8())
            assertEquals("android", body.getString("platform"))
            assertEquals("fcm-token-123", body.getString("pushToken"))
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `submitCsat posts without bearer auth`() = runBlocking {
        val session = selfService()
        try {
            val score = session.submitCsat(token = "csat-token", score = 5, comment = "Great!")
            assertTrue(score in 1..5)
            val request = server.requests.single { it.path == "/api/v1/csat" }
            assertNull(request.getHeader("Authorization"), "CSAT authenticates through the link token")
        } finally {
            session.destroy()
        }
    }

    @Test
    fun `external token mode never calls init`() = runBlocking {
        val providerToken = mintToken()
        var providerCalls = 0
        val session = SubizaSession.externalToken(apiUrl = server.baseUrl) {
            providerCalls += 1
            providerToken
        }
        try {
            val conversations = session.listConversations()
            assertTrue(conversations.isNotEmpty())
            assertEquals(1, providerCalls)
            assertTrue(
                server.requests.none { it.path == "/api/v1/widget/init" },
                "external-token mode must never run self-service init",
            )
            val request = server.requests.single { it.path == "/api/v1/client/conversations" }
            assertEquals("Bearer $providerToken", request.getHeader("Authorization"))
        } finally {
            session.destroy()
        }
    }
}
