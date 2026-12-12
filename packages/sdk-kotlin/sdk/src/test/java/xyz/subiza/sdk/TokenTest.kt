package xyz.subiza.sdk

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class TokenTest {
    @Test
    fun `decodes a well-formed sw1 token`() {
        val token = mintToken(
            workspaceId = "ws_test",
            contactId = "contact-uuid",
            expiresInSeconds = 3600,
            anonymousToken = "anon-abc",
        )
        val claims = assertNotNull(decodeSubizaToken(token))
        assertEquals("ws_test", claims.workspaceId)
        assertEquals("contact-uuid", claims.contactId)
        assertEquals("anon-abc", claims.anonymousToken)
        val expectedExp = System.currentTimeMillis() / 1000 + 3600
        kotlin.test.assertTrue(
            kotlin.math.abs(claims.exp - expectedExp) < 5,
            "exp must be roughly now+3600, got ${claims.exp}",
        )
    }

    @Test
    fun `decodes a token without anonymousToken`() {
        val claims = assertNotNull(decodeSubizaToken(mintToken(anonymousToken = null)))
        assertNull(claims.anonymousToken)
    }

    @Test
    fun `rejects malformed tokens without throwing`() {
        assertNull(decodeSubizaToken(""))
        assertNull(decodeSubizaToken("sw1"))
        assertNull(decodeSubizaToken("sw1."))
        assertNull(decodeSubizaToken("sw1.notbase64!!!.sig"))
        assertNull(decodeSubizaToken("xx1.aaaa.sig"))
        assertNull(decodeSubizaToken("sw1.aGVsbG8.sig"), "valid base64 of non-json must fail")
    }
}
