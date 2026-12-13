import XCTest
import os
@testable import Subiza

/// Collects realtime events into a synchronized list. Subscription through
/// addListener is synchronous and total — unlike stream-based subscription,
/// no event can race ahead of it.
private final class EventLog {
    private let lock = OSAllocatedUnfairLock(initialState: [SubizaRealtimeEvent]())
    // Optional-var rather than let: the listener closure captures self weakly,
    // which is only legal after every stored property is initialized.
    private var id: UUID?
    private let connection: SubizaRealtimeConnection

    init(connection: SubizaRealtimeConnection) {
        self.connection = connection
        id = connection.addListener { [weak self] event in
            self?.lock.withLock { $0.append(event) }
        }
    }

    func cancel() {
        if let id { connection.removeListener(id) }
    }

    private func snapshot() -> [SubizaRealtimeEvent] {
        lock.withLock { $0 }
    }

    func awaitEvent(
        timeoutMs: Int = 5_000,
        predicate: (SubizaRealtimeEvent) -> Bool
    ) async throws -> SubizaRealtimeEvent {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while true {
            if let match = snapshot().first(where: predicate) { return match }
            guard Date() < deadline else {
                throw NSError(
                    domain: "EventLog",
                    code: 1,
                    userInfo: [NSLocalizedDescriptionKey: "timed out waiting for event; got \(snapshot().map { $0.kindName })"]
                )
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }
}

private extension SubizaRealtimeEvent {
    var kindName: String {
        switch self {
        case .connection: return "connection"
        case .messageCreated: return "messageCreated"
        case .syncBatch: return "syncBatch"
        case .syncRequired: return "syncRequired"
        case .typing: return "typing"
        case .messageRead: return "messageRead"
        case .supportPresence: return "supportPresence"
        case .error: return "error"
        }
    }
}

final class RealtimeTests: XCTestCase {
    var server: FixtureServer!

    override func setUp() async throws {
        server = FixtureServer()
        server.useStandardFixtures()
        try server.start()
    }

    override func tearDown() {
        server.close()
    }

    private func directConnection(
        initialLastSeq: Int64 = 12,
        onAuthFailure: (() -> Void)? = nil,
        pingIntervalMs: Int64 = 25_000,
        baseBackoffMs: Int64 = 50
    ) -> SubizaRealtimeConnection {
        SubizaRealtimeConnection(
            apiUrl: server.baseUrl,
            urlSession: URLSession(configuration: .default),
            getToken: { mintToken() },
            initialLastSeq: initialLastSeq,
            onAuthFailure: onAuthFailure,
            pingIntervalMs: pingIntervalMs,
            baseBackoffMs: baseBackoffMs
        )
    }

    func testConnectsLazilyAndSendsSyncWithInitialLastSeq() async throws {
        let connection = directConnection()
        XCTAssertEqual(server.sockets.count, 0, "constructing must not open sockets")

        let log = EventLog(connection: connection)
        connection.start()
        let socket = try await server.awaitSocket()

        try await server.awaitFrames(socket: socket, count: 1)
        let frames = socket.receivedJson()
        XCTAssertEqual(frames.first?["type"] as? String, "sync")
        XCTAssertEqual(frames.first?["lastSeq"] as? Int, 12)

        if case .connection(let connected) = try await log.awaitEvent(predicate: { event in
            if case .connection = event { return true }
            return false
        }) {
            XCTAssertTrue(connected)
        } else {
            XCTFail("expected a connection event")
        }
        log.cancel()
        connection.close()
    }

    func testTimelineEventCreatedDeliversTypedMessageAndAdvancesLastSeq() async throws {
        let connection = directConnection()
        let log = EventLog(connection: connection)
        connection.start()
        let socket = try await server.awaitSocket()

        guard let message = loadFixtureObject("send-message-response.json")["message"] as? [String: Any] else {
            return XCTFail("fixture must carry a message")
        }
        socket.send(["type": "timeline.event.created", "message": message])

        guard case .messageCreated(let created) = try await log.awaitEvent(predicate: { event in
            if case .messageCreated = event { return true }
            return false
        }) else {
            return XCTFail("expected messageCreated")
        }
        XCTAssertEqual(created.id, "evt_0191e9b57c007aa0800000000000301")
        XCTAssertEqual(created.seqNum, 13)

        let deadline = Date().addingTimeInterval(3)
        while connection.lastSeq != 13 {
            guard Date() < deadline else {
                return XCTFail("lastSeq must advance to 13, got \(connection.lastSeq)")
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        log.cancel()
        connection.close()
    }

    func testPresenceAndReadFramesMapToTypedEvents() async throws {
        let connection = directConnection()
        let log = EventLog(connection: connection)
        connection.start()
        let socket = try await server.awaitSocket()

        socket.send([
            "type": "presence.typing",
            "conversationId": "conv_1",
            "typers": [[
                "actorType": "agent",
                "userId": "u_1",
                "name": "Aline",
                "startedAt": "2026-01-05T10:03:00Z",
            ]],
        ])
        socket.send([
            "type": "message.read",
            "conversationId": "conv_1",
            "seqNum": 12,
            "readerType": "agent",
            "readAt": "2026-01-05T10:04:00Z",
        ])
        socket.send(["type": "presence.support", "online": true, "onlineAgents": 2])

        guard case .typing(_, let typers) = try await log.awaitEvent(predicate: { event in
            if case .typing = event { return true }
            return false
        }) else {
            return XCTFail("expected typing")
        }
        XCTAssertEqual(typers.first?.name, "Aline")

        guard case .messageRead(_, let seqNum, let readerType, _) = try await log.awaitEvent(predicate: { event in
            if case .messageRead = event { return true }
            return false
        }) else {
            return XCTFail("expected messageRead")
        }
        XCTAssertEqual(readerType, "agent")
        XCTAssertEqual(seqNum, 12)

        guard case .supportPresence(let online, let onlineAgents) = try await log.awaitEvent(predicate: { event in
            if case .supportPresence = event { return true }
            return false
        }) else {
            return XCTFail("expected supportPresence")
        }
        XCTAssertTrue(online)
        XCTAssertEqual(onlineAgents, 2)
        log.cancel()
        connection.close()
    }

    func testSendsPingFramesAtConfiguredInterval() async throws {
        let connection = directConnection(pingIntervalMs: 200)
        connection.start()
        let socket = try await server.awaitSocket()

        // sync + at least one ping within a couple of seconds.
        try await server.awaitFrames(socket: socket, count: 2, timeoutMs: 2_000)
        let types = socket.receivedJson().compactMap { $0["type"] as? String }
        XCTAssertTrue(types.contains("ping"), "expected a ping frame in \(types)")
        connection.close()
    }

    func testCloseCode1008ReportsAuthFailure() async throws {
        let failureCount = LockedCounter()
        let connection = directConnection(onAuthFailure: { failureCount.increment() })
        connection.start()
        let socket = try await server.awaitSocket()

        socket.closeWith(code: 1008)

        let deadline = Date().addingTimeInterval(3)
        while failureCount.value == 0 {
            guard Date() < deadline else {
                return XCTFail("close 1008 must report auth failure")
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
        XCTAssertEqual(failureCount.value, 1)
        connection.close()
    }

    func testReconnectsAfterAbnormalClose() async throws {
        let connection = directConnection()
        connection.start()
        let socket = try await server.awaitSocket()
        socket.closeWith(code: 1011)

        try await server.awaitSocketCount(2)
        connection.close()
    }

    func testCloseIsPermanentNoReconnect() async throws {
        let connection = directConnection()
        connection.start()
        _ = try await server.awaitSocket()
        connection.close()

        let countAfterClose = server.sockets.count
        try? await Task.sleep(nanoseconds: 700_000_000)
        XCTAssertEqual(server.sockets.count, countAfterClose)
    }

    func testSendTypingAndReadReceiptEmitProtocolFrames() async throws {
        let connection = directConnection()
        connection.start()
        let socket = try await server.awaitSocket()
        try await server.awaitFrames(socket: socket, count: 1) // consume sync

        connection.sendTyping(conversationId: "conv_1", isTyping: true)
        connection.sendReadReceipt(conversationId: "conv_1", seqNum: 14)

        try await server.awaitFrames(socket: socket, count: 3) // sync + typing + read
        let frames = socket.receivedJson()
        guard let typing = frames.first(where: { $0["type"] as? String == "presence.typing" }) else {
            return XCTFail("expected a typing frame in \(frames)")
        }
        XCTAssertEqual(typing["conversationId"] as? String, "conv_1")
        XCTAssertEqual(typing["isTyping"] as? Bool, true)
        guard let read = frames.first(where: { $0["type"] as? String == "message.read" }) else {
            return XCTFail("expected a read frame in \(frames)")
        }
        XCTAssertEqual(read["seqNum"] as? Int, 14)
        connection.close()
    }
}

private final class LockedCounter {
    private let lock = OSAllocatedUnfairLock(initialState: 0)

    var value: Int {
        lock.withLock { $0 }
    }

    func increment() {
        lock.withLock { $0 += 1 }
    }
}
