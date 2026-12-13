package xyz.subiza.sdk

import org.json.JSONObject

/**
 * Client-side decoding of `sw1` widget tokens (PROTOCOL.md §2.3).
 *
 * Tokens are `sw1.<base64url-json>.<hmac>` where the payload carries `exp`.
 * The signature is never verified here — the server does that — but reading
 * the expiry is safe for *scheduling renewal*: a corrupted payload at worst
 * makes the client renew slightly early or fall back to the reactive 401 path.
 *
 * Decoding is implemented in pure Kotlin so it works across Android API 24+
 * without `java.util.Base64` (API 26+) or `android.util.Base64`.
 */

/** Parsed payload of a `sw1` token. */
data class SubizaTokenClaims(
    val workspaceId: String,
    val contactId: String,
    /** Expiry in unix seconds. */
    val exp: Long,
    val anonymousToken: String?,
)

private const val BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

private fun decodeBase64Url(segment: String): ByteArray? {
    val bytes = ArrayList<Byte>((segment.length * 3) / 4)
    var buffer = 0
    var bits = 0
    for (ch in segment) {
        if (ch == '=') break
        val mapped = when (ch) {
            '-' -> '+'
            '_' -> '/'
            else -> ch
        }
        val index = BASE64_CHARS.indexOf(mapped)
        if (index == -1) return null
        buffer = (buffer shl 6) or index
        bits += 6
        if (bits >= 8) {
            bits -= 8
            bytes.add(((buffer shr bits) and 0xff).toByte())
        }
    }
    return bytes.toByteArray()
}

/** Parses the payload of a `sw1` token. Returns null for malformed input. */
fun decodeSubizaToken(token: String): SubizaTokenClaims? {
    val parts = token.split('.')
    if (parts.size != 3 || parts[0] != "sw1") return null
    val body = parts[1]
    if (body.isEmpty()) return null
    return try {
        val raw = decodeBase64Url(body) ?: return null
        val jsonText = String(raw, Charsets.UTF_8)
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
    } catch (e: org.json.JSONException) {
        null
    }
}
