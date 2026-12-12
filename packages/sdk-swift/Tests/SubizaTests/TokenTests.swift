import XCTest
@testable import Subiza

final class TokenTests: XCTestCase {
    func testDecodesWellFormedSw1Token() {
        let token = mintToken(workspaceId: "ws_test", contactId: "contact-uuid", expiresInSeconds: 3600, anonymousToken: "anon-abc")
        guard let claims = decodeSubizaToken(token) else {
            return XCTFail("well-formed token must decode")
        }
        XCTAssertEqual(claims.workspaceId, "ws_test")
        XCTAssertEqual(claims.contactId, "contact-uuid")
        XCTAssertEqual(claims.anonymousToken, "anon-abc")
        let expectedExp = Int64(Date().timeIntervalSince1970) + 3600
        XCTAssertTrue(abs(claims.exp - expectedExp) < 5, "exp must be roughly now+3600, got \(claims.exp)")
    }

    func testDecodesTokenWithoutAnonymousToken() {
        guard let claims = decodeSubizaToken(mintToken(anonymousToken: nil)) else {
            return XCTFail("well-formed token must decode")
        }
        XCTAssertNil(claims.anonymousToken)
    }

    func testRejectsMalformedTokensWithoutThrowing() {
        XCTAssertNil(decodeSubizaToken(""))
        XCTAssertNil(decodeSubizaToken("sw1"))
        XCTAssertNil(decodeSubizaToken("sw1."))
        XCTAssertNil(decodeSubizaToken("sw1.notbase64!!!.sig"))
        XCTAssertNil(decodeSubizaToken("xx1.aaaa.sig"))
        XCTAssertNil(decodeSubizaToken("sw1.aGVsbG8.sig"), "valid base64 of non-json must fail")
    }

    func testRenewalDelayIsNinetyPercentOfTtlWithFloor() {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let token = mintToken(expiresInSeconds: 3600)
        let delay = renewalDelayMs(token: token, nowMs: nowMs)
        XCTAssertNotNil(delay)
        // 3600s minus 360s (10%) = 3240s ± tolerance for execution time.
        XCTAssertTrue(abs(Double(delay! - 3_240_000)) < 10_000, "got \(delay!)")
    }

    func testRenewalDelayAppliesSixtySecondFloorForShortTtls() {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let token = mintToken(expiresInSeconds: 120)
        let delay = renewalDelayMs(token: token, nowMs: nowMs)
        XCTAssertNotNil(delay)
        // 120s minus 60s floor margin = 60s.
        XCTAssertTrue(abs(Double(delay! - 60_000)) < 10_000, "got \(delay!)")
    }

    func testRenewalDelayIsZeroForExpiredAndNilForGarbage() {
        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
        let expired = mintToken(expiresInSeconds: -10)
        XCTAssertEqual(renewalDelayMs(token: expired, nowMs: nowMs), 0)
        XCTAssertNil(renewalDelayMs(token: "garbage", nowMs: nowMs))
    }

    func testRenewalRetryBackoffIsCappedExponential() {
        XCTAssertEqual(renewalRetryDelayMs(attempt: 0), 5_000)
        XCTAssertEqual(renewalRetryDelayMs(attempt: 1), 10_000)
        XCTAssertEqual(renewalRetryDelayMs(attempt: 2), 20_000)
        XCTAssertEqual(renewalRetryDelayMs(attempt: 20), 300_000, "cap at 5 minutes")
    }
}
