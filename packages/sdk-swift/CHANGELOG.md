# Changelog

## 0.1.0

Initial release.

- Headless session client: self-service and external-token modes, automatic
  renewal with backoff, single-flight 401 backstop
- Realtime WebSocket lane with sequence-cursor sync, ping keepalive, jittered
  reconnects, and auth-failure escalation
- Conversation controller: optimistic sends with retry/discard, typing in both
  directions, deduped read receipts, 5s polling fallback
- `SubizaChatSheet` SwiftUI view: message list, composer, delivery ticks,
  typing indicator, attachment-picker hook, brand contrast, overridable strings
