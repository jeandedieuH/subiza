package xyz.subiza.sdk

import org.json.JSONObject
import java.util.Base64

/**
 * Client-side decoding of `sw1` widget tokens (PROTOCOL.md §2.3).
 *
 * Tokens are `sw1.<base64url-json>.<hmac>` where the payload carries `exp`.
 * The signature is never verified here — the server does that — but reading
 * the expiry is safe for *scheduling renewal*: a corrupted payload at worst
 * makes the client renew slightly early or fall back to the reactive 401 path.
 */

/** Parsed payload of a `sw1` token. */
data class SubizaTokenClaims(
    val workspaceId: String,
    val contactId: String,
    /** Expiry in unix seconds. */
    val exp: Long,
    val anonymousToken: String?,
)

/** Parses the payload of a `sw1` token. Returns null for malformed input. */
fun decodeSubizaToken(token: String): SubizaTokenClaims? {
    val parts = token.split('.')
    if (parts.size != 3 || parts[0] != "sw1") return null
    val body = parts[1]
    if (body.isEmpty()) return null
    return try {
        // java.util.Base64 url decoder handles unpadded input leniently.
        val jsonText = String(Base64.getUrlDecoder().decode(body), Charsets.UTF_8)
        val parsed = JSONObject(jsonText)
        val workspaceId = parsed.optString("workspaceId", "")
        val contactId = parsed.optString("contactId", "")
        val exp = parsed.optLong("exp", 0)
        if (workspaceId.isEmpty() || contactId.isEmpty() || exp <= 0) return null
        SubizaTokenClaims(
            workspaceId = workspaceId,
            contactId = contactId,
            exp = exp,
            anonymousToken = if (parsed.has("anonymousToken") && !parsed.isNull("anonymousToken")) {
                parsed.optString("anonymousToken")
            } else {
                null
            },
        )
    } catch (e: IllegalArgumentException) {
        null
    } catch (e: org.json.JSONException) {
        null
    }
}
