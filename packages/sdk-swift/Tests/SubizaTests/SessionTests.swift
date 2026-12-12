import XCTest
@testable import Subiza

final class SessionTests: XCTestCase {
    var server: FixtureServer!

    override func setUp() async throws {
        server = FixtureServer()
        server.useStandardFixtures()
        try server.start()
    }

    override func tearDown() {
        server.close()
    }

    private func selfService(
        storage: SubizaStorageAdapter? = nil,
        identity: SubizaIdentity? = nil
    ) -> SubizaSession {
        SubizaSession.selfService(
            apiUrl: server.baseUrl,
            workspaceId: "ws_example",
            identity: identity,
            storage: storage
        )
    }

    private func requestBodies(path: String) -> [[String: Any]] {
        server.requests
            .filter { $0.path == path }
            .compactMap { try? JSONSerialization.jsonObject(with: $0.body) as? [String: Any] }
    }

    func testConnectSendsCorrectInitShapeAndParsesSessionInfo() async throws {
        let session = selfService()
        let info = try await session.connect()

        XCTAssertEqual(info?.contactId, "cnt_0191e9b57c007aa0800000000000001")
        XCTAssertEqual(info?.conversationId, "conv_0191e9b57c007aa0800000000000100")
        XCTAssertEqual(info?.merged, true)
        XCTAssertEqual(info?.supportOnline, true)
        XCTAssertEqual(info?.lastSeq, 12)
        XCTAssertEqual(info?.branding.workspaceName, "Fixture Co")
        XCTAssertEqual(info?.branding.brandColor, "#1D4ED8")
        XCTAssertEqual(info?.messages.count, 3)
        XCTAssertEqual(info?.messages[1].actorType, .agent)
        XCTAssertEqual(info?.messages[1].actorName, "Aline")
        XCTAssertEqual(info?.messages[0].deliveryStatus, .read)

        let inits = requestBodies(path: "/api/v1/widget/init")
        XCTAssertEqual(inits.count, 1)
        XCTAssertEqual(inits.first?["workspaceId"] as? String, "ws_example")
        XCTAssertNil(inits.first?["anonymousToken"], "first visit must not send an anonymousToken")
        session.destroy()
    }

    func testPersistsAnonymousTokenAndReusesItOnNextSession() async throws {
        let storage = MemoryStorage()

        let first = selfService(storage: storage)
        try await first.connect()
        first.destroy()

        let second = selfService(storage: storage)
        try await second.connect()
        let inits = requestBodies(path: "/api/v1/widget/init")
        XCTAssertEqual(inits.count, 2)
        XCTAssertEqual(inits[1]["anonymousToken"] as? String, "anon_8f42ac19d3e24f10a1b2c3d4e5f60718")
        second.destroy()
    }

    func testSendsIdentityFieldsWhenProvided() async throws {
        let session = selfService(
            identity: SubizaIdentity(userId: "user_42", userHash: "deadbeef", name: "Jean", email: "jean@example.com")
        )
        try await session.connect()
        let bodies = requestBodies(path: "/api/v1/widget/init")
        let body = bodies.first
        XCTAssertEqual(body?["userId"] as? String, "user_42")
        XCTAssertEqual(body?["userHash"] as? String, "deadbeef")
        XCTAssertEqual(body?["name"] as? String, "Jean")
        XCTAssertEqual(body?["email"] as? String, "jean@example.com")
        session.destroy()
    }

    func testCarriesTheSessionTokenAsBearerToken() async throws {
        let session = selfService()
        _ = try await session.listConversations()
        let request = server.requests.first { $0.path == "/api/v1/client/conversations" }
        XCTAssertTrue(request?.headers["authorization"]?.hasPrefix("Bearer sw1.") == true)
        session.destroy()
    }

    func testUnexpected401ForcesRenewalAndRetriesExactlyOnce() async throws {
        server.script(method: "GET", path: "/api/v1/client/conversations", responses: [
            (loadFixture("error-401.json"), 401),
            (loadFixture("conversations-list.json"), 200),
        ])
        let session = selfService()
        let conversations = try await session.listConversations()

        XCTAssertFalse(conversations.isEmpty)
        let inits = server.requests.filter { $0.path == "/api/v1/widget/init" }.count
        XCTAssertEqual(inits, 2, "the 401 must trigger exactly one token renewal")
        let fetches = server.requests.filter { $0.path == "/api/v1/client/conversations" }.count
        XCTAssertEqual(fetches, 2, "the failed request must be retried exactly once")
        session.destroy()
    }

    func testRepeated401SurfacesTheApiError() async throws {
        server.script(method: "GET", path: "/api/v1/client/conversations", responses: [
            (loadFixture("error-401.json"), 401),
            (loadFixture("error-401.json"), 401),
        ])
        let session = selfService()
        do {
            _ = try await session.listConversations()
            XCTFail("repeated 401 must surface")
        } catch let error as SubizaApiError {
            XCTAssertEqual(error.status, 401)
        }
        // 1 init + 1 renewal + 2 attempts — no infinite retry loop.
        let fetches = server.requests.filter { $0.path == "/api/v1/client/conversations" }.count
        XCTAssertEqual(fetches, 2)
        session.destroy()
    }

    func testListConversationsParsesTheFixture() async throws {
        let session = selfService()
        let conversations = try await session.listConversations()
        XCTAssertFalse(conversations.isEmpty)
        XCTAssertTrue(conversations.first?.id.hasPrefix("conv_") == true)
        XCTAssertNotNil(conversations.first?.lastEventPreview)
        session.destroy()
    }

    func testListMessagesParsesTheFixture() async throws {
        let session = selfService()
        let messages = try await session.listMessages(conversationId: "conv_0191e9b57c007aa0800000000000100")
        XCTAssertEqual(messages.count, 3)
        XCTAssertEqual(messages.map { $0.seqNum }, [10, 11, 12])
        session.destroy()
    }

    func testSendMessagePostsCorrectBodyAndParsesResult() async throws {
        let session = selfService()
        let result = try await session.sendMessage(
            conversationId: "conv_0191e9b57c007aa0800000000000100",
            bodyMarkdown: "Thanks for your help!"
        )
        XCTAssertEqual(result.message.id, "evt_0191e9b57c007aa0800000000000301")
        let bodies = requestBodies(path: "/api/v1/widget/messages")
        XCTAssertEqual(bodies.first?["bodyMarkdown"] as? String, "Thanks for your help!")
        XCTAssertEqual(bodies.first?["conversationId"] as? String, "conv_0191e9b57c007aa0800000000000100")
        session.destroy()
    }

    func testUploadAttachmentSendsMultipartWithFilename() async throws {
        let session = selfService()
        let bytes = "hello world".data(using: .utf8)!
        let attachment = try await session.uploadAttachment(
            file: .fromBytes(bytes, filename: "hello.txt", mimeType: "text/plain")
        )
        XCTAssertTrue(attachment.id.hasPrefix("att_"))

        let request = server.requests.first { $0.path == "/api/v1/widget/attachments" }
        let contentType = request?.headers["content-type"] ?? ""
        XCTAssertTrue(contentType.contains("multipart/form-data"), "content-type was \(contentType)")
        XCTAssertTrue(contentType.contains("boundary="))
        let bodyText = String(data: request?.body ?? Data(), encoding: .utf8) ?? ""
        XCTAssertTrue(bodyText.contains("hello.txt"), "multipart body must carry the filename")
        XCTAssertTrue(bodyText.contains("hello world"), "multipart body must carry the bytes")
        session.destroy()
    }

    func testRegisterPushDevicePostsDeviceInfo() async throws {
        let session = selfService()
        let registered = try await session.registerPushDevice(platform: "ios", pushToken: "apns-token-abc")
        XCTAssertTrue(registered)
        let bodies = requestBodies(path: "/api/v1/widget/mobile/devices")
        XCTAssertEqual(bodies.first?["platform"] as? String, "ios")
        XCTAssertEqual(bodies.first?["pushToken"] as? String, "apns-token-abc")
        session.destroy()
    }

    func testSubmitCsatPostsWithoutBearerAuth() async throws {
        let session = selfService()
        let score = try await session.submitCsat(token: "csat-token-xyz", score: 5, comment: "great")
        XCTAssertEqual(score, 5)
        let request = server.requests.first { $0.path == "/api/v1/csat" }
        XCTAssertNil(request?.headers["authorization"], "CSAT must not carry bearer auth")
        session.destroy()
    }

    func testExternalTokenModeNeverCallsInit() async throws {
        var provided = 0
        let session = SubizaSession.externalToken(apiUrl: server.baseUrl) {
            provided += 1
            return mintToken()
        }
        _ = try await session.listConversations()
        XCTAssertTrue(server.requests.none { $0.path == "/api/v1/widget/init" }, "external mode must never call init")
        XCTAssertEqual(provided, 1)
        session.destroy()
    }
}

private extension Array {
    func none(_ predicate: (Element) -> Bool) -> Bool {
        !contains(where: predicate)
    }
}
