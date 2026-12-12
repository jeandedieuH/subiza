/// Client-side decoding of `sw1` widget tokens (PROTOCOL.md §2.3).
///
/// Tokens are `sw1.<base64url-json>.<hmac>` where the payload carries `exp`.
/// The signature is never verified here — the server does that — but reading
/// the expiry is safe for *scheduling renewal*: a corrupted payload at worst
/// makes the client renew slightly early or fall back to the reactive 401
/// path.
library;

import 'dart:convert';

/// Parsed payload of a `sw1` token.
class SubizaTokenClaims {
  const SubizaTokenClaims({
    required this.workspaceId,
    required this.contactId,
    required this.exp,
    this.anonymousToken,
  });

  final String workspaceId;
  final String contactId;

  /// Expiry in unix seconds.
  final int exp;
  final String? anonymousToken;
}

/// Parses the payload of a `sw1` token. Returns null for malformed input.
SubizaTokenClaims? decodeSubizaToken(String token) {
  final parts = token.split('.');
  if (parts.length != 3 || parts[0] != 'sw1') return null;
  final body = parts[1];
  if (body.isEmpty) return null;
  try {
    // dart:convert's base64 decoder requires correct padding; JWT-style
    // base64url segments omit it, so restore before decoding.
    final normalized = base64Url.normalize(body);
    final jsonText = utf8.decode(base64Url.decode(normalized));
    final parsed = jsonDecode(jsonText);
    if (parsed is! Map<String, dynamic>) return null;
    final workspaceId = parsed['workspaceId'];
    final contactId = parsed['contactId'];
    final exp = parsed['exp'];
    if (workspaceId is! String || contactId is! String || exp is! num) {
      return null;
    }
    return SubizaTokenClaims(
      workspaceId: workspaceId,
      contactId: contactId,
      exp: exp.toInt(),
      anonymousToken: parsed['anonymousToken'] is String ? parsed['anonymousToken'] as String : null,
    );
  } on FormatException {
    return null;
  }
}
