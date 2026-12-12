import XCTest
@testable import Subiza

final class ConversationTests: XCTestCase {
    var server: FixtureServer!

    override func setUp() async throws {
        server = FixtureServer()
        server.useStandardFixtures()
        try server.start()
    }

    override func tearDown() {
        server.close()
    }

    private func selfService() -> SubizaSession {
        SubizaSession.selfService(apiUrl: server.baseUrl, workspaceId: "ws_example")
    }

    /// Polls the MainActor-isolated state until the predicate matches.
    private func awaitState(
        controller: SubizaConversationController,
        timeoutMs: Int = 5_000,
        description: String,
        predicate: @escaping (SubizaConversationState) -> Bool
    ) async throws -> SubizaConversationState {
        let deadline = Date().addingTimeInterval(TimeInterval(timeoutMs) / 1000)
        while true {
            let state = await controller.state
            if predicate(state) { return state }
            guard Date() < deadline else {
                throw NSError(
                    domain: "ConversationTests",
                    code: 1,
                    userInfo: [NSLocalizedDescriptionKey: "timed out waiting for state (\(description)); status=\(state.status) messages=\(state.messages.count) error=\(state.error ?? "nil")"]
                )
            }
            try? await Task.sleep(nanoseconds: 10_000_000)
        }
    }

    func testFollowModeBindsInitConversationAndSeedsMessages() async throws {
        let session = selfService()
        let controller = await session.conversation()

        let ready = try await awaitState(
            controller: controller,
            description: "ready state after lazy bind",
            predicate: { $0.status == "ready" }
        )

        XCTAssertEqual(ready.conversationId, "conv_0191e9b57c007aa0800000000000100")
        XCTAssertEqual(ready.messages.count, 3, "init seed must populate without a REST fetch")
        XCTAssertEqual(ready.messages.map { $0.seqNum }, [10, 11, 12])
        XCTAssertTrue(ready.supportOnline)
        XCTAssertTrue(
            server.requests.allSatisfy { !$0.path.contains("/messages") },
            "seeded controller must not refetch over REST"
        )
        await controller.destroy()
        session.destroy()
    }

    func testSendOptimisticallyEchoesThenReplacesWithServerMessage() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })

        Task {
            await controller.send(bodyMarkdown: "Thanks for your help!")
        }

        let withEcho = try await awaitState(
            controller: controller,
            description: "pending echo before server confirmation",
            predicate: { $0.messages.contains { $0.localState == "pending" } }
        )
        guard let echo = withEcho.messages.last(where: { $0.localState == "pending" }) else {
            return XCTFail("echo must exist in the matched state")
        }
        XCTAssertEqual(echo.actorType, .contact)
        XCTAssertEqual(echo.bodyMarkdown, "Thanks for your help!")
        XCTAssertEqual(withEcho.messages.count, 4)

        let settled = try await awaitState(
            controller: controller,
            description: "server-confirmed message replacing the echo",
            predicate: { $0.messages.contains { $0.id == "evt_0191e9b57c007aa0800000000000301" } }
        )
        XCTAssertFalse(
            settled.messages.contains { $0.localState != nil },
            "the pending echo must be replaced, not merged alongside"
        )
        XCTAssertFalse(settled.sending)
        await controller.destroy()
        session.destroy()
    }

    func testFailedSendMarksEchoFailedAndRetryResends() async throws {
        server.script(method: "POST", path: "/api/v1/widget/messages", responses: [
            (#"{"error":"server exploded"}"#, 500),
            (loadFixture("send-message-response.json"), 201),
        ])
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })

        await controller.send(bodyMarkdown: "first attempt fails")
        let failed = try await awaitState(
            controller: controller,
            description: "failed echo",
            predicate: { $0.messages.contains { $0.localState == "failed" } }
        )
        guard let failedEcho = failed.messages.first(where: { $0.localState == "failed" }) else {
            return XCTFail("failed echo must exist")
        }
        XCTAssertNotNil(failedEcho.localId)

        await controller.retryLocal(failedEcho.localId!)
        let recovered = try await awaitState(
            controller: controller,
            description: "retry confirmed by server",
            predicate: { $0.messages.contains { $0.id == "evt_0191e9b57c007aa0800000000000301" } }
        )
        XCTAssertFalse(recovered.messages.contains { $0.localState != nil })
        let sends = server.requests.filter { $0.path == "/api/v1/widget/messages" }.count
        XCTAssertEqual(sends, 2, "exactly one original attempt plus one retry")
        await controller.destroy()
        session.destroy()
    }

    func testDiscardLocalRemovesFailedEcho() async throws {
        server.script(method: "POST", path: "/api/v1/widget/messages", responses: [
            (#"{"error":"server exploded"}"#, 500),
        ])
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })

        await controller.send(bodyMarkdown: "will fail")
        let failed = try await awaitState(
            controller: controller,
            description: "failed echo",
            predicate: { $0.messages.contains { $0.localState == "failed" } }
        )
        guard let echo = failed.messages.first(where: { $0.localState == "failed" }) else {
            return XCTFail("failed echo must exist")
        }

        await controller.discardLocal(echo.localId!)
        let restored = try await awaitState(
            controller: controller,
            description: "post-discard state",
            predicate: { $0.messages.count == 3 && !$0.messages.contains { $0.localState != nil } }
        )
        XCTAssertEqual(restored.messages.count, 3, "discard must restore the pre-send list")
        await controller.destroy()
        session.destroy()
    }

    func testOutboundTypingImmediateTrueThenIdleFalseAfter3s() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()
        try await server.awaitFrames(socket: socket, count: 1) // consume sync

        await controller.setTyping(true)

        let deadline = Date().addingTimeInterval(5)
        var sawStart = false
        var sawStop = false
        while !sawStop && Date() < deadline {
            for frame in socket.receivedJson() where frame["type"] as? String == "presence.typing" {
                if frame["isTyping"] as? Bool == true { sawStart = true }
                if frame["isTyping"] as? Bool == false { sawStop = true }
            }
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        XCTAssertTrue(sawStart, "setTyping(true) must send immediately")
        XCTAssertTrue(sawStop, "the 3s idle timer must send isTyping=false")
        await controller.destroy()
        session.destroy()
    }

    func testInboundTypingPopulatesActorsAndAgentMessageClearsThem() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()

        socket.send([
            "type": "presence.typing",
            "conversationId": "conv_0191e9b57c007aa0800000000000100",
            "typers": [[
                "actorType": "agent",
                "userId": "u_1",
                "name": "Aline",
                "startedAt": "2026-01-05T10:03:00Z",
            ]],
        ])

        let withTyping = try await awaitState(
            controller: controller,
            description: "typing actor visible",
            predicate: { !$0.typingActors.isEmpty }
        )
        XCTAssertEqual(withTyping.typingActors.first?.name, "Aline")

        // An agent message in the conversation clears the typing indicator.
        socket.send([
            "type": "timeline.event.created",
            "message": [
                "id": "evt_agent_clears_typing",
                "conversationId": "conv_0191e9b57c007aa0800000000000100",
                "seqNum": 13,
                "actorType": "agent",
                "actorName": "Aline",
                "bodyMarkdown": "hello!",
                "attachments": [],
                "createdAt": "2026-01-05T10:03:30Z",
            ],
        ])

        let cleared = try await awaitState(
            controller: controller,
            description: "typing cleared after agent message",
            predicate: { $0.typingActors.isEmpty && $0.messages.contains { $0.id == "evt_agent_clears_typing" } }
        )
        XCTAssertTrue(cleared.typingActors.isEmpty)
        await controller.destroy()
        session.destroy()
    }

    func testMarkReadSendsOneDedupedReceiptForNewestSupportMessage() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()
        try await server.awaitFrames(socket: socket, count: 1) // consume sync

        // Push a new agent message so the read position advances past the seed.
        guard var message = loadFixtureObject("send-message-response.json")["message"] as? [String: Any] else {
            return XCTFail("fixture must carry a message")
        }
        message["id"] = "evt_agent_new"
        message["seqNum"] = 14
        message["actorType"] = "agent"
        socket.send(["type": "timeline.event.created", "message": message])
        _ = try await awaitState(
            controller: controller,
            description: "agent message merged",
            predicate: { $0.messages.contains { $0.id == "evt_agent_new" } }
        )

        await controller.markRead()
        await controller.markRead() // second call must be deduped

        let deadline = Date().addingTimeInterval(3)
        var readFrames: [[String: Any]] = []
        while Date() < deadline {
            readFrames = socket.receivedJson().filter { $0["type"] as? String == "message.read" }
            if !readFrames.isEmpty { break }
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        XCTAssertEqual(readFrames.count, 1, "exactly one read receipt must go out")
        XCTAssertEqual(readFrames.first?["seqNum"] as? Int, 14, "receipt covers the newest support message")
        await controller.destroy()
        session.destroy()
    }

    func testAgentReadFramesMarkContactMessagesAsRead() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()

        // Seed has contact messages at seq 10 (already read) and 12 (delivered).
        socket.send([
            "type": "message.read",
            "conversationId": "conv_0191e9b57c007aa0800000000000100",
            "seqNum": 12,
            "readerType": "agent",
            "readAt": "2026-01-05T10:04:00Z",
        ])

        let read = try await awaitState(
            controller: controller,
            description: "contact message marked read",
            predicate: { state in
                state.messages.contains { $0.seqNum == 12 && $0.deliveryStatus == .read }
            }
        )
        guard let seq12 = read.messages.first(where: { $0.seqNum == 12 }) else {
            return XCTFail("seq 12 must exist")
        }
        XCTAssertEqual(seq12.readAt, "2026-01-05T10:04:00Z")
        await controller.destroy()
        session.destroy()
    }

    func testPollingFallbackRefreshesWhileSocketDisconnected() async throws {
        server.refuseWebSockets = true
        let session = selfService()
        let controller = await session.conversation(pollIntervalMs: 200)
        _ = try await awaitState(
            controller: controller,
            description: "ready despite refused socket",
            predicate: { $0.status == "ready" }
        )

        try await server.awaitRequests(pathSubstring: "/messages", count: 2, timeoutMs: 5_000)
        await controller.destroy()
        session.destroy()
    }

    func testLiveFramesForOtherConversationsIgnoredWhenPinned() async throws {
        let session = selfService()
        let controller = await session.conversation(conversationId: "conv_0191e9b57c007aa0800000000000100")
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()

        socket.send([
            "type": "timeline.event.created",
            "message": [
                "id": "evt_other_conversation",
                "conversationId": "conv_somebody_else",
                "seqNum": 99,
                "actorType": "contact",
                "bodyMarkdown": "not for us",
                "attachments": [],
                "createdAt": "2026-01-05T10:05:00Z",
            ],
        ])

        // Give the frame time to be (mis)handled, then assert nothing changed.
        try? await Task.sleep(nanoseconds: 500_000_000)
        let state = await controller.state
        XCTAssertFalse(
            state.messages.contains { $0.id == "evt_other_conversation" },
            "frames for other conversations must be ignored"
        )
        await controller.destroy()
        session.destroy()
    }

    func testSyncRequiredTriggersRestRefresh() async throws {
        let session = selfService()
        let controller = await session.conversation()
        _ = try await awaitState(controller: controller, description: "ready", predicate: { $0.status == "ready" })
        let socket = try await server.awaitSocket()

        socket.send(["type": "sync.required", "reason": "test"])

        try await server.awaitRequests(pathSubstring: "/messages", count: 1, timeoutMs: 5_000)
        await controller.destroy()
        session.destroy()
    }
}
