# subiza

Flutter SDK for the [Subiza](https://subiza.xyz) support chat platform — a headless
session client, realtime conversation state machines, and a native chat sheet UI.

**Zero third-party runtime dependencies.** The entire client lane (HTTP, multipart
uploads, WebSocket realtime, token renewal) is implemented on `dart:io`, and the
chat sheet is built on `package:flutter/widgets.dart` alone — no Material
dependency, no state-management lock-in. Riverpod, Bloc, Provider, or plain
`setState` apps can all bind to it.

## Features

- Self-service visitor sessions (anonymous or HMAC-identified) and externally-minted token sessions
- Automatic token renewal (~90% of TTL) with capped backoff and a single-flight 401 backstop
- Visitor continuity: the anonymous token persists through your storage adapter of choice
- Full REST resource coverage: conversations, messages, attachments, push-device registration, proactive evaluation, CSAT submission
- Realtime over WebSocket with sequence-cursor sync, ping keepalive, and jittered backoff reconnects
- Headless conversation controller: optimistic sends with retry/discard, typing indicators in both directions, read receipts, polling fallback while disconnected
- Drop-in `SubizaChatSheet` chat UI with brand-color contrast resolution and overridable strings

## Getting started

```dart
import 'package:subiza/subiza.dart';

final session = SubizaSession(
  SubizaSelfServiceOptions(
    apiUrl: 'https://app.subiza.xyz',
    workspaceId: 'ws_your_workspace',
    // Optional HMAC identity for logged-in users:
    // identity: SubizaIdentity(userId: 'u_42', userHash: hashFromYourBackend),
  ),
);

// Present the chat sheet:
await showSubizaChatSheet(context, session: session);
```

That's the whole integration for the common single-inbox case. The sheet binds the
visitor's conversation, loads history, syncs in realtime, and handles sends,
typing, and read receipts.

## Persistence

By default, visitor identity lives for the process lifetime. To survive app
restarts, pass any `SubizaStorageAdapter` implementation — three lines with
`shared_preferences` or `flutter_secure_storage`:

```dart
class PrefsStorage implements SubizaStorageAdapter {
  @override
  Future<String?> getItem(String key) async =>
      (await SharedPreferences.getInstance()).getString(key);
  @override
  Future<void> setItem(String key, String value) async =>
      (await SharedPreferences.getInstance()).setString(key, value);
  @override
  Future<void> removeItem(String key) async =>
      (await SharedPreferences.getInstance()).remove(key);
}
```

## Headless usage

Every layer underneath the UI is public and usable on its own:

```dart
final controller = session.conversation();
final subscription = controller.listen((state) {
  // state.messages, state.typingActors, state.connected, state.sending, …
});

await controller.send(bodyMarkdown: 'Hi there');
controller.setTyping(true);
controller.markRead();
```

Resource methods on the session: `listConversations`, `createConversation`,
`listMessages`, `sendMessage`, `uploadAttachment`, `registerPushDevice`,
`evaluateProactive`, `submitCsat`.

## Attachments

The sheet does not bundle a picker — your app owns file picking. Supply
`onPickAttachments` and the sheet uploads and attaches whatever you return:

```dart
showSubizaChatSheet(
  context,
  session: session,
  onPickAttachments: () async {
    final result = await FilePicker.platform.pickFiles();
    // …map to SubizaAttachmentUpload.fromBytes/fromPath
  },
);
```

## Push notifications

The SDK exposes `session.registerPushDevice(platform: 'android' /* or 'ios' */, pushToken: token)`.
Your app owns the FCM/APNs integration (e.g. `firebase_messaging`); pass the token
through whenever it is issued or refreshed.

## Strings and branding

All sheet copy defaults to English and is overridable:

```dart
SubizaChatSheet(
  session: session,
  brandColor: const Color(0xFFD6A829), // foreground auto-resolved for contrast
  strings: const SubizaChatStrings().copyWith(composerPlaceholder: 'Écris un message'),
)
```

## Platform support and scope

Android and iOS. The sheet renders message bodies as plain text (markdown rendering
is a documented fast-follow, matching the React Native SDK). Prechat forms and
voice notes are not yet part of the native UI surface. `flutter web` is
intentionally unsupported — the JavaScript SDKs cover browsers.

## License

Apache-2.0 — see LICENSE.
