package xyz.subiza.sdk

import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit

/**
 * Fixture-driven test harness: MockWebServer serving the shared wire fixtures
 * from `packages/sdk-core/contract/fixtures` over real localhost HTTP and
 * real WebSockets — the same gold-standard approach as the Flutter suite.
 *
 * The `sessionToken` inside init fixtures is rewritten with a freshly-minted
 * `sw1` token at serve time: fixtures are canonical for shape, but token
 * expiry must be relative to the test run or renewal behavior would rot as
 * wall-clock time passes.
 */

fun loadFixture(name: String): String {
    val candidates = listOf(
        File("../sdk-core/contract/fixtures/$name"),
        File("../../sdk-core/contract/fixtures/$name"),
    )
    val file = candidates.firstOrNull { it.exists() }
        ?: error("fixture not found: $name (tried ${candidates.map { it.path }})")
    return file.readText()
}

fun loadFixtureObject(name: String): JSONObject = JSONObject(loadFixture(name))

/** Mints an unsigned-shape-valid sw1 token — tests never verify the signature. */
fun mintToken(
    workspaceId: String = "ws_example",
    contactId: String = "0191e9b5-7c00-7aa0-8000-000000000001",
    expiresInSeconds: Long = 3600,
    anonymousToken: String? = null,
): String {
    val claims = JSONObject()
        .put("workspaceId", workspaceId)
        .put("contactId", contactId)
        .put("exp", System.currentTimeMillis() / 1000 + expiresInSeconds)
    anonymousToken?.let { claims.put("anonymousToken", it) }
    val body = java.util.Base64.getUrlEncoder().withoutPadding()
        .encodeToString(claims.toString().toByteArray(Charsets.UTF_8))
    return "sw1.$body.fakesig"
}

/** A connected WebSocket client as seen by the server. */
class ServerSocket : WebSocketListener() {
    val received = CopyOnWriteArrayList<String>()
    private var webSocket: WebSocket? = null
    private val latch = java.util.concurrent.CountDownLatch(1)

    override fun onOpen(webSocket: WebSocket, response: Response) {
        this.webSocket = webSocket
        latch.countDown()
    }

    override fun onMessage(webSocket: WebSocket, text: String) {
        received.add(text)
    }

    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        // The default listener never answers close frames, so the handshake
        // stalls and MockWebServer.shutdown() times out on the open socket.
        webSocket.close(code, null)
    }

    fun send(frame: JSONObject) {
        webSocket?.send(frame.toString())
    }

    fun closeWith(code: Int) {
        webSocket?.close(code, null)
    }

    /** Waits until at least [count] frames have arrived (with timeout). */
    fun awaitFrames(count: Int, timeoutMs: Long = 5_000) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (received.size < count) {
            check(System.currentTimeMillis() < deadline) {
                "timed out waiting for $count frames; got ${received.size}: $received"
            }
            Thread.sleep(10)
        }
    }

    fun receivedJson(): List<JSONObject> = received.map { JSONObject(it) }
}

/** The localhost fixture server with programmable routes and WS capture. */
class FixtureServer {
    val server = MockWebServer()
    val requests = CopyOnWriteArrayList<RecordedRequest>()
    val sockets = CopyOnWriteArrayList<ServerSocket>()

    /** Route table: `METHOD /path` → response body (+ status). Replaceable mid-test. */
    val routes = mutableMapOf<String, Pair<String, Int>>()

    /** Ordered response scripts: each matching request consumes the next entry;
     * the final entry repeats once exhausted. */
    val scripts = mutableMapOf<String, MutableList<Pair<String, Int>>>()

    /** When true, WebSocket upgrade requests are rejected — drives the polling fallback. */
    @Volatile
    var refuseWebSockets = false

    init {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path?.substringBefore('?') ?: ""
                val key = "${request.method} $path"
                requests.add(request)

                if (path == "/ws/widget") {
                    if (refuseWebSockets) {
                        return MockResponse().setResponseCode(400)
                    }
                    val socket = ServerSocket()
                    sockets.add(socket)
                    return MockResponse().withWebSocketUpgrade(socket)
                }

                var entry: Pair<String, Int>? = null
                val scriptEntries = scripts[key]
                if (scriptEntries != null && scriptEntries.isNotEmpty()) {
                    entry = scriptEntries.removeAt(0)
                    // The final entry repeats forever once the script is exhausted.
                    if (scriptEntries.isEmpty()) scriptEntries.add(entry)
                }
                if (entry == null) entry = routes[key]

                if (entry != null) {
                    var body = entry.first
                    if (key == "POST /api/v1/widget/init") {
                        val parsed = JSONObject(body)
                        parsed.put("sessionToken", mintToken())
                        body = parsed.toString()
                    }
                    return MockResponse()
                        .setResponseCode(entry.second)
                        .setHeader("Content-Type", "application/json")
                        .setBody(body)
                }

                return MockResponse()
                    .setResponseCode(404)
                    .setHeader("Content-Type", "application/json")
                    .setBody("{\"error\":\"not found\"}")
            }
        }
    }

    val baseUrl: String get() = server.url("").toString().trimEnd('/')

    fun respond(method: String, path: String, body: String, status: Int = 200) {
        routes["$method $path"] = body to status
    }

    fun script(method: String, path: String, responses: List<Pair<String, Int>>) {
        scripts["$method $path"] = responses.toMutableList()
    }

    /** Installs the standard fixture-backed routes. */
    fun useStandardFixtures() {
        respond("POST", "/api/v1/widget/init", loadFixture("init-response-returning.json"))
        respond("GET", "/api/v1/client/conversations", loadFixture("conversations-list.json"))
        respond(
            "GET",
            "/api/v1/client/conversations/conv_0191e9b57c007aa0800000000000100/messages",
            loadFixture("messages-list.json"),
        )
        respond("POST", "/api/v1/widget/messages", loadFixture("send-message-response.json"), 201)
        respond("POST", "/api/v1/client/conversations", loadFixture("send-message-response.json"), 201)
        respond("POST", "/api/v1/widget/attachments", loadFixture("attachment-upload-response.json"), 201)
        respond("POST", "/api/v1/widget/mobile/devices", loadFixture("register-push-response.json"))
        respond("POST", "/api/v1/widget/proactive/evaluate", loadFixture("proactive-trigger.json"))
        respond("POST", "/api/v1/csat", loadFixture("csat-response.json"))
    }

    /** Waits until at least [count] requests matching [pathSubstring] arrived. */
    fun awaitRequests(pathSubstring: String, count: Int = 1, timeoutMs: Long = 5_000) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (requests.count { it.path?.contains(pathSubstring) == true } < count) {
            check(System.currentTimeMillis() < deadline) {
                "timed out waiting for $count requests to $pathSubstring; " +
                    "got ${requests.map { "${it.method} ${it.path}" }}"
            }
            Thread.sleep(10)
        }
    }

    /** Waits until at least one socket is connected and returns the newest. */
    fun awaitSocket(timeoutMs: Long = 5_000): ServerSocket {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (sockets.isEmpty()) {
            check(System.currentTimeMillis() < deadline) { "timed out waiting for a WebSocket connection" }
            Thread.sleep(10)
        }
        return sockets.last()
    }

    fun awaitSocketCount(count: Int, timeoutMs: Long = 5_000) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (sockets.size < count) {
            check(System.currentTimeMillis() < deadline) {
                "timed out waiting for $count sockets; got ${sockets.size}"
            }
            Thread.sleep(10)
        }
    }

    fun start() {
        server.start()
    }

    fun close() {
        server.shutdown()
    }
}
