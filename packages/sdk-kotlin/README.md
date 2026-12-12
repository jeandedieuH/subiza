# Subiza Android SDK

Android SDK for the [Subiza](https://subiza.xyz) support chat platform — a headless
session client, realtime conversation state machines, and a Jetpack Compose chat
sheet UI.

**One dependency pair, deliberately**: OkHttp + okio. Android's framework has no
WebSocket client at all, and OkHttp is the de-facto platform standard. Everything
else is platform-provided (`org.json`, coroutines/`StateFlow`, Compose).

## Features

- Self-service visitor sessions (anonymous or HMAC-identified) and externally-minted token sessions
- Automatic token renewal (~90% of TTL) with capped backoff and a single-flight 401 backstop
- Visitor continuity: the anonymous token persists through your storage adapter of choice
- Full REST resource coverage: conversations, messages, attachments, push-device registration, proactive evaluation, CSAT submission
- Realtime over WebSocket with sequence-cursor sync, ping keepalive, and jittered backoff reconnects
- Headless conversation controller: optimistic sends with retry/discard, typing indicators in both directions, read receipts, polling fallback while disconnected
- Drop-in `SubizaChatSheet` composable with brand-color contrast resolution and overridable strings

## Requirements

- Android minSdk 24+, compileSdk 35
- Kotlin 2.x, Jetpack Compose (for the UI layer — the headless client is Compose-free)

## Getting started

```kotlin
val session = SubizaSession.selfService(
    apiUrl = "https://app.subiza.xyz",
    workspaceId = "ws_your_workspace",
    // Optional HMAC identity for logged-in users:
    // identity = SubizaIdentity(userId = "u_42", userHash = hashFromYourBackend),
)

// In your Compose tree:
SubizaChatSheet(session = session)
```

That's the whole integration for the common single-inbox case. The sheet binds the
visitor's conversation, loads history, syncs in realtime, and handles sends,
typing, and read receipts.

## Persistence

By default, visitor identity lives for the process lifetime. To survive app
restarts, pass any `SubizaStorageAdapter` implementation — three lines with
`SharedPreferences` or DataStore:

```kotlin
class PrefsStorage(context: Context) : SubizaStorageAdapter {
    private val prefs = context.getSharedPreferences("subiza", Context.MODE_PRIVATE)
    override suspend fun getItem(key: String): String? = prefs.getString(key, null)
    override suspend fun setItem(key: String, value: String) { prefs.edit().putString(key, value).apply() }
    override suspend fun removeItem(key: String) { prefs.edit().remove(key).apply() }
}
```

## Headless usage

Every layer underneath the UI is public and usable on its own:

```kotlin
val controller = session.conversation()
scope.launch {
    controller.state.collect { state ->
        // state.messages, state.typingActors, state.connected, state.sending, …
    }
}

controller.send(bodyMarkdown = "Hi there")
controller.setTyping(true)
controller.markRead()
```

Resource methods on the session: `listConversations`, `createConversation`,
`listMessages`, `sendMessage`, `uploadAttachment`, `registerPushDevice`,
`evaluateProactive`, `submitCsat`.

`destroy()` never cancels a host-provided coroutine scope — session resources are
supervised independently, so embedding the SDK in your app's lifecycle is safe.

## Attachments

The sheet does not bundle a picker — your app owns file picking (e.g. the
`ActivityResultContracts` pickers). Supply `onPickAttachments` and the sheet
uploads and attaches whatever you return:

```kotlin
SubizaChatSheet(
    session = session,
    onPickAttachments = {
        // launch your picker, then map results to SubizaAttachmentUpload
        // (fromBytes / fromFile) and return the list
        emptyList()
    },
)
```

## Push notifications

The SDK exposes `session.registerPushDevice(platform = "android", pushToken = token)`.
Your app owns the FCM integration (`FirebaseMessagingService`); pass the token
through whenever it is issued or refreshed.

## Strings and branding

All sheet copy defaults to English and is overridable:

```kotlin
SubizaChatSheet(
    session = session,
    brandColor = Color(0xFFD6A829), // foreground auto-resolved for contrast
    strings = SubizaChatStrings().copy(composerPlaceholder = "Écris un message"),
)
```

## Scope

Message bodies render as plain text (markdown rendering is a documented fast-follow,
matching the React Native and Flutter SDKs). Prechat forms and voice notes are not
yet part of the native UI surface.

## Building and testing

```bash
# needs an Android SDK with platform 35 — set sdk.dir in local.properties
./gradlew :sdk:testDebugUnitTest   # 42 fixture-driven tests (MockWebServer)
./gradlew :sdk:assembleRelease     # the publishable AAR
./gradlew :sdk:publishToMavenLocal # validates the xyz.subiza:sdk coordinates locally
```

## License

Apache-2.0 — see LICENSE.
