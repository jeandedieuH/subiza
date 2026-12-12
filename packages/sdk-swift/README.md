# Subiza Swift SDK

Swift SDK for the [Subiza](https://subiza.xyz) support chat platform — a headless
session client, realtime conversation state machines, and a SwiftUI chat sheet UI.

**Zero third-party dependencies.** The entire client lane (HTTP, multipart
uploads, WebSocket realtime, token renewal) is implemented on Foundation
(`URLSession`, `URLSessionWebSocketTask`), and the test harness runs on
Network.framework — both ship with the OS.

## Features

- Self-service visitor sessions (anonymous or HMAC-identified) and externally-minted token sessions
- Automatic token renewal (~90% of TTL) with capped backoff and a single-flight 401 backstop
- Visitor continuity: the anonymous token persists through your storage adapter of choice
- Full REST resource coverage: conversations, messages, attachments, push-device registration, proactive evaluation, CSAT submission
- Realtime over WebSocket with sequence-cursor sync, ping keepalive, and jittered backoff reconnects
- Headless conversation controller: optimistic sends with retry/discard, typing indicators in both directions, read receipts, polling fallback while disconnected
- Drop-in `SubizaChatSheet` SwiftUI view with brand-color contrast resolution and overridable strings

## Requirements

- iOS 16+ (the package also builds for macOS 13+, which is how CI tests it)
- Swift 5.9+

## Installation

During monorepo development, add the package by path. At publish time the
package is distributed through a read-only mirror repository (SPM remote
dependencies require `Package.swift` at a repo root).

## Getting started

```swift
import Subiza

let session = SubizaSession.selfService(
    apiUrl: "https://app.subiza.xyz",
    workspaceId: "ws_your_workspace",
    // Optional HMAC identity for logged-in users:
    // identity: SubizaIdentity(userId: "u_42", userHash: hashFromYourBackend)
)

// In your SwiftUI tree (inside a .sheet, fullScreenCover, or NavigationStack):
SubizaChatSheet(session: session)
```

That's the whole integration for the common single-inbox case. The sheet binds the
visitor's conversation, loads history, syncs in realtime, and handles sends,
typing, and read receipts.

## Persistence

By default, visitor identity lives for the process lifetime. To survive app
restarts, pass any `SubizaStorageAdapter` implementation — a few lines with
`UserDefaults` or the Keychain:

```swift
final class DefaultsStorage: SubizaStorageAdapter {
    func getItem(_ key: String) async -> String? { UserDefaults.standard.string(forKey: key) }
    func setItem(_ key: String, _ value: String) async { UserDefaults.standard.set(value, forKey: key) }
    func removeItem(_ key: String) async { UserDefaults.standard.removeObject(forKey: key) }
}
```

## Headless usage

Every layer underneath the UI is public and usable on its own. The controller is
`@MainActor` — state mutations are serialized on the main actor, which makes it
directly bindable in SwiftUI (`@Published`) and Combine-friendly everywhere else:

```swift
let controller = await session.conversation()
Task {
    for await _ in controller.$state.values {
        // controller.state.messages, .typingActors, .connected, .sending, …
    }
}

await controller.send(bodyMarkdown: "Hi there")
await controller.setTyping(true)
await controller.markRead()
```

Resource methods on the session: `listConversations`, `createConversation`,
`listMessages`, `sendMessage`, `uploadAttachment`, `registerPushDevice`,
`evaluateProactive`, `submitCsat`.

## Attachments

The sheet does not bundle a picker — your app owns file picking (`PhotosPicker`,
`UIDocumentPickerViewController`, …). Supply `onPickAttachments` and the sheet
uploads and attaches whatever you return:

```swift
SubizaChatSheet(
    session: session,
    onPickAttachments: {
        // present your picker, then map results to SubizaAttachmentUpload
        // (.fromBytes / .fromFile) and return the array
        []
    }
)
```

## Push notifications

The SDK exposes `session.registerPushDevice(platform: "ios", pushToken: token)`.
Your app owns the APNs integration (`UNUserNotificationCenter`,
`didRegisterForRemoteNotifications`); pass the device token through whenever it
is issued.

## Strings and branding

All sheet copy defaults to English and is overridable:

```swift
var strings = SubizaChatStrings()
strings.composerPlaceholder = "Écris un message"

SubizaChatSheet(
    session: session,
    brandColor: Color(red: 214/255, green: 168/255, blue: 41/255), // foreground auto-resolved
    strings: strings
)
```

## Scope

Message bodies render as plain text (markdown rendering is a documented fast-follow,
matching the other native SDKs). Prechat forms and voice notes are not yet part of
the native UI surface.

## Testing

```bash
swift test    # fixture-driven tests against a Network.framework localhost server
```

## License

Apache-2.0 — see LICENSE.
