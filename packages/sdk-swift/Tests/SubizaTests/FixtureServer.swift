import CryptoKit
import Foundation
import Network
import os

// Fixture-driven test harness: an NWListener-based localhost server speaking
// real HTTP and RFC 6455 WebSocket, serving the shared wire fixtures from
// `packages/sdk-core/contract/fixtures` — the same gold-standard approach as
// the Flutter (dart:io) and Kotlin (MockWebServer) suites. No third-party
// dependencies: Network.framework ships with the OS.
//
// The `sessionToken` inside init fixtures is rewritten with a freshly-minted
// `sw1` token at serve time: fixtures are canonical for shape, but token
// expiry must be relative to the test run or renewal behavior would rot as
// wall-clock time passes.

func fixtureURL(_ name: String) -> URL {
    // #filePath is Tests/SubizaTests/FixtureServer.swift inside packages/sdk-swift;
    // the fixtures live in the sibling package sdk-core.
    URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent() // FixtureServer.swift
        .deletingLastPathComponent() // SubizaTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // sdk-swift — leaving packages/
        .appendingPathComponent("sdk-core/contract/fixtures/\(name)")
}

func loadFixture(_ name: String) -> String {
    let url = fixtureURL(name)
    guard let text = try? String(contentsOf: url, encoding: .utf8) else {
        fatalError("fixture not found: \(name) at \(url.path)")
    }
    return text
}

func loadFixtureObject(_ name: String) -> [String: Any] {
    let data = loadFixture(name).data(using: .utf8)!
    return (try! JSONSerialization.jsonObject(with: data)) as! [String: Any]
}

/// Mints an unsigned-shape-valid sw1 token — tests never verify the signature.
func mintToken(
    workspaceId: String = "ws_example",
    contactId: String = "0191e9b5-7c00-7aa0-8000-000000000001",
    expiresInSeconds: Int64 = 3600,
    anonymousToken: String? = nil
) -> String {
    var claims: [String: Any] = [
        "workspaceId": workspaceId,
        "contactId": contactId,
        "exp": Int64(Date().timeIntervalSince1970) + expiresInSeconds,
    ]
    if let anonymousToken { claims["anonymousToken"] = anonymousToken }
    let body = try! JSONSerialization.data(withJSONObject: claims)
    let base64url = body.base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    return "sw1.\(base64url).fakesig"
}

/// One HTTP request as seen by the fixture server.
struct RecordedRequest {
    let method: String
    let path: String
    let body: Data
    let headers: [String: String]
}

/// A connected WebSocket client as seen by the server.
final class ServerSocket {
    /// Mutable wire state, grouped so the lock's protected surface is explicit.
    private struct SocketState {
        var received: [String] = []
        var buffer = Data()
    }

    let connection: NWConnection
    private let server: FixtureServer
    private let lock = OSAllocatedUnfairLock(initialState: SocketState())

    init(connection: NWConnection, server: FixtureServer) {
        self.connection = connection
        self.server = server
    }

    var receivedCount: Int {
        lock.withLock { $0.received.count }
    }

    func receivedJson() -> [[String: Any]] {
        lock.withLock { $0.received }.compactMap { raw in
            guard let data = raw.data(using: .utf8) else { return nil }
            return try? JSONSerialization.jsonObject(with: data) as? [String: Any]
        }
    }

    func snapshot() -> [String] {
        lock.withLock { $0.received }
    }

    /// Sends a text frame, RFC 6455 server-side (unmasked).
    func send(_ object: [String: Any]) {
        let data = try! JSONSerialization.data(withJSONObject: object)
        sendFrame(opcode: 0x1, payload: data)
    }

    func closeWith(code: UInt16) {
        var payload = Data()
        payload.append(UInt8(code >> 8))
        payload.append(UInt8(code & 0xFF))
        sendFrame(opcode: 0x8, payload: payload)
    }

    private func sendFrame(opcode: UInt8, payload: Data) {
        var frame = Data()
        frame.append(0x80 | opcode) // FIN + opcode
        if payload.count < 126 {
            frame.append(UInt8(payload.count))
        } else if payload.count <= 0xFFFF {
            frame.append(126)
            frame.append(UInt8((payload.count >> 8) & 0xFF))
            frame.append(UInt8(payload.count & 0xFF))
        } else {
            frame.append(127)
            for shift in stride(from: 56, through: 0, by: -8) {
                frame.append(UInt8((payload.count >> shift) & 0xFF))
            }
        }
        frame.append(payload)
        connection.send(content: frame, completion: .contentProcessed { _ in })
    }

    /// Accumulates bytes and decodes complete frames. Client frames are masked per RFC.
    func consume(_ data: Data) {
        lock.withLock { $0.buffer.append(data) }
        drainFrames()
    }

    private func drainFrames() {
        while true {
            let available = lock.withLock { $0.buffer }
            guard available.count >= 2 else { return }
            let bytes = [UInt8](available)
            let opcode = bytes[0] & 0x0F
            let masked = (bytes[1] & 0x80) != 0
            var length = Int(bytes[1] & 0x7F)
            var offset = 2
            if length == 126 {
                guard available.count >= 4 else { return }
                length = Int(bytes[2]) << 8 | Int(bytes[3])
                offset = 4
            } else if length == 127 {
                guard available.count >= 10 else { return }
                length = 0
                for i in 0..<8 {
                    length = length << 8 | Int(bytes[2 + i])
                }
                offset = 10
            }
            let maskSize = masked ? 4 : 0
            guard available.count >= offset + maskSize + length else { return }

            var payload = Data(bytes[offset + maskSize..<offset + maskSize + length])
            if masked {
                let mask = Array(bytes[offset..<offset + 4])
                var unmasked = Data()
                for (index, byte) in payload.enumerated() {
                    unmasked.append(byte ^ mask[index % 4])
                }
                payload = unmasked
            }

            let consumedEnd = offset + maskSize + length
            lock.withLock { state in
                state.buffer = Data(state.buffer.suffix(from: consumedEnd))
            }

            switch opcode {
            case 0x1: // text
                if let text = String(data: payload, encoding: .utf8) {
                    lock.withLock { $0.received.append(text) }
                }
            case 0x8: // close — echo per RFC
                sendFrame(opcode: 0x8, payload: payload)
                server.socketClosed(self)
            case 0x9: // ping → pong with the same payload
                sendFrame(opcode: 0xA, payload: payload)
            default:
                break
            }
        }
    }
}

/// The localhost fixture server with programmable routes and WS capture.
final class FixtureServer {
    /// Mutable capture state, grouped so the lock's protected surface is explicit.
    private struct ServerState {
        var requests: [RecordedRequest] = []
        var sockets: [ServerSocket] = []
        var port: UInt16 = 0
    }

    private var listener: NWListener?
    let queue = DispatchQueue(label: "subiza.fixture-server")

    private let lock = OSAllocatedUnfairLock(initialState: ServerState())

    var requests: [RecordedRequest] {
        lock.withLock { $0.requests }
    }

    var sockets: [ServerSocket] {
        lock.withLock { $0.sockets }
    }

    /// Route table: `METHOD /path` → response body (+ status). Replaceable mid-test.
    var routes: [String: (String, Int)] = [:]

    /// Ordered response scripts: each matching request consumes the next entry;
    /// the final entry repeats once exhausted.
    var scripts: [String: [(String, Int)]] = [:]

    /// When true, WebSocket upgrade requests are rejected — drives the polling fallback.
    var refuseWebSockets = false

    var port: UInt16 {
        lock.withLock { $0.port }
    }
    var baseUrl: String { "http://127.0.0.1:\(port)" }

    func respond(method: String, path: String, body: String, status: Int = 200) {
        routes["\(method) \(path)"] = (body, status)
    }

    func script(method: String, path: String, responses: [(String, Int)]) {
        scripts["\(method) \(path)"] = responses
    }

    /// Installs the standard fixture-backed routes.
    func useStandardFixtures() {
        respond(method: "POST", path: "/api/v1/widget/init", body: loadFixture("init-response-returning.json"))
        respond(method: "GET", path: "/api/v1/client/conversations", body: loadFixture("conversations-list.json"))
        respond(
            method: "GET",
            path: "/api/v1/client/conversations/conv_0191e9b57c007aa0800000000000100/messages",
            body: loadFixture("messages-list.json")
        )
        respond(method: "POST", path: "/api/v1/widget/messages", body: loadFixture("send-message-response.json"), status: 201)
        respond(method: "POST", path: "/api/v1/client/conversations", body: loadFixture("send-message-response.json"), status: 201)
        respond(method: "POST", path: "/api/v1/widget/attachments", body: loadFixture("attachment-upload-response.json"), status: 201)
        respond(method: "POST", path: "/api/v1/widget/mobile/devices", body: loadFixture("register-push-response.json"))
        respond(method: "POST", path: "/api/v1/widget/proactive/evaluate", body: loadFixture("proactive-trigger.json"))
        respond(method: "POST", path: "/api/v1/csat", body: loadFixture("csat-response.json"))
    }

    func start() throws {
        let params = NWParameters.tcp
        let listener = try NWListener(using: params, on: .any)
        self.listener = listener
        listener.newConnectionHandler = { [weak self] connection in
            self?.accept(connection)
        }
        listener.stateUpdateHandler = { [weak self] state in
            if case .ready = state, let self {
                self.lock.withLock { serverState in
                    if serverState.port == 0, let p = listener.port?.rawValue {
                        serverState.port = p
                    }
                }
            }
        }
        listener.start(queue: queue)
        // Wait for the port assignment.
        let deadline = Date().addingTimeInterval(5)
        while port == 0 {
            guard Date() < deadline else { throw NSError(domain: "FixtureServer", code: 1) }
            Thread.sleep(forTimeInterval: 0.005)
        }
    }

    func close() {
        let openSockets = sockets
        for socket in openSockets {
            socket.connection.cancel()
        }
        listener?.cancel()
        listener = nil
    }

    // MARK: - Accept + HTTP parsing

    private func accept(_ connection: NWConnection) {
        let state = ConnectionState(connection: connection)
        connection.start(queue: queue)
        receiveMore(state)
    }

    private final class ConnectionState {
        let connection: NWConnection
        var buffer = Data()
        var upgraded = false
        var socket: ServerSocket?

        init(connection: NWConnection) {
            self.connection = connection
        }
    }

    private func receiveMore(_ state: ConnectionState) {
        state.connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data {
                if state.upgraded, let socket = state.socket {
                    socket.consume(data)
                } else {
                    state.buffer.append(data)
                    self.processHttp(state)
                }
            }
            if error == nil && !isComplete {
                self.receiveMore(state)
            }
        }
    }

    private func processHttp(_ state: ConnectionState) {
        guard !state.upgraded else { return }
        guard let headerEnd = state.buffer.range(of: Data([0x0D, 0x0A, 0x0D, 0x0A])) else { return }
        let headerData = state.buffer[state.buffer.startIndex..<headerEnd.lowerBound]
        guard let headerText = String(data: headerData, encoding: .utf8) else { return }
        let lines = headerText.components(separatedBy: "\r\n")
        let requestLine = lines[0].components(separatedBy: " ")
        guard requestLine.count >= 2 else { return }
        let method = requestLine[0]
        let fullPath = requestLine[1]
        var headers: [String: String] = [:]
        for line in lines.dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let key = line[line.startIndex..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
            headers[key] = value
        }
        let contentLength = Int(headers["content-length"] ?? "0") ?? 0
        let bodyStart = headerEnd.upperBound
        guard state.buffer.count >= bodyStart + contentLength else { return }
        let body = state.buffer[bodyStart..<(bodyStart + contentLength)]
        let remainder = state.buffer[(bodyStart + contentLength)...]

        let record = RecordedRequest(method: method, path: fullPath, body: Data(body), headers: headers)
        lock.withLock { state in
            state.requests.append(record)
        }

        let path = fullPath.components(separatedBy: "?").first ?? fullPath

        if path == "/ws/widget" {
            handleWebSocketUpgrade(state, headers: headers, remainder: Data(remainder))
            return
        }

        let key = "\(method) \(path)"
        var entry: (String, Int)?
        if var scriptEntries = scripts[key], !scriptEntries.isEmpty {
            let first = scriptEntries.removeFirst()
            // The final entry repeats forever once the script is exhausted.
            if scriptEntries.isEmpty { scriptEntries.append(first) }
            scripts[key] = scriptEntries
            entry = first
        }
        if entry == nil { entry = routes[key] }

        if let entry {
            var responseBody = entry.0
            if key == "POST /api/v1/widget/init",
               let data = responseBody.data(using: .utf8),
               var parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                parsed["sessionToken"] = mintToken()
                if let rewritten = try? JSONSerialization.data(withJSONObject: parsed),
                   let text = String(data: rewritten, encoding: .utf8) {
                    responseBody = text
                }
            }
            writeHttpResponse(state, status: entry.1, body: responseBody)
        } else {
            writeHttpResponse(state, status: 404, body: #"{"error":"not found"}"#)
        }
    }

    private func writeHttpResponse(_ state: ConnectionState, status: Int, body: String) {
        let statusText: String
        switch status {
        case 200: statusText = "OK"
        case 201: statusText = "Created"
        case 400: statusText = "Bad Request"
        case 401: statusText = "Unauthorized"
        case 404: statusText = "Not Found"
        case 500: statusText = "Internal Server Error"
        default: statusText = "Status"
        }
        let bodyData = body.data(using: .utf8) ?? Data()
        var response = "HTTP/1.1 \(status) \(statusText)\r\n"
        response += "Content-Type: application/json\r\n"
        response += "Content-Length: \(bodyData.count)\r\n"
        response += "Connection: close\r\n\r\n"
        var data = response.data(using: .utf8)!
        data.append(bodyData)
        // Connection: close — the fixture server never pipelining-complicates tests.
        state.connection.send(content: data, completion: .contentProcessed { _ in
            state.connection.cancel()
        })
    }

    // MARK: - WebSocket upgrade

    private func handleWebSocketUpgrade(_ state: ConnectionState, headers: [String: String], remainder: Data) {
        if refuseWebSockets {
            writeHttpResponse(state, status: 400, body: #"{"error":"websockets refused"}"#)
            return
        }
        // Sec-WebSocket-Accept = base64(sha1(key + RFC6455 GUID)).
        let key = headers["sec-websocket-key"] ?? ""
        let acceptInput = (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
        let digest = Insecure.SHA1.hash(data: acceptInput.data(using: .utf8)!)
        let accept = Data(digest).base64EncodedString()

        var response = "HTTP/1.1 101 Switching Protocols\r\n"
        response += "Upgrade: websocket\r\n"
        response += "Connection: Upgrade\r\n"
        response += "Sec-WebSocket-Accept: \(accept)\r\n\r\n"
        let socket = ServerSocket(connection: state.connection, server: self)
        state.upgraded = true
        state.socket = socket
        lock.withLock { $0.sockets.append(socket) }
        state.connection.send(content: response.data(using: .utf8)!, completion: .contentProcessed { [weak self] _ in
            guard self != nil else { return }
            if !remainder.isEmpty {
                socket.consume(remainder)
            }
        })
    }

    func socketClosed(_ socket: ServerSocket) {
        // The echo close frame has been sent; cancel after a breath so the
        // client sees the close handshake rather than a TCP reset.
        queue.asyncAfter(deadline: .now() + 0.05) {
            socket.connection.cancel()
        }
    }

    // MARK: - Await helpers

    func awaitRequests(pathSubstring: String, count: Int = 1, timeoutMs: Int = 5_000) async throws {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while true {
            let matching = lock.withLock { $0.requests.filter { $0.path.contains(pathSubstring) } }
            if matching.count >= count { return }
            guard Date() < deadline else {
                let seen = lock.withLock { $0.requests.map { "\($0.method) \($0.path)" } }
                throw NSError(
                    domain: "FixtureServer",
                    code: 2,
                    userInfo: [NSLocalizedDescriptionKey: "timed out waiting for \(count) requests to \(pathSubstring); got \(seen)"]
                )
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func awaitSocket(timeoutMs: Int = 5_000) async throws -> ServerSocket {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while true {
            if let socket = lock.withLock({ $0.sockets.last }) { return socket }
            guard Date() < deadline else {
                throw NSError(domain: "FixtureServer", code: 3, userInfo: [NSLocalizedDescriptionKey: "timed out waiting for a WebSocket connection"])
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func awaitSocketCount(_ count: Int, timeoutMs: Int = 5_000) async throws {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while true {
            let current = lock.withLock { $0.sockets.count }
            if current >= count { return }
            guard Date() < deadline else {
                throw NSError(domain: "FixtureServer", code: 4, userInfo: [NSLocalizedDescriptionKey: "timed out waiting for \(count) sockets; got \(current)"])
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func awaitFrames(socket: ServerSocket, count: Int, timeoutMs: Int = 5_000) async throws {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while socket.receivedCount < count {
            guard Date() < deadline else {
                throw NSError(
                    domain: "FixtureServer",
                    code: 5,
                    userInfo: [NSLocalizedDescriptionKey: "timed out waiting for \(count) frames; got \(socket.receivedCount): \(socket.snapshot())"]
                )
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }
}
