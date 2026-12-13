# @subiza/core

Framework-agnostic core primitives for [Subiza](https://subiza.xyz) customer-facing SDKs, with zero runtime dependencies. Three entry points:

| Subpath               | Audience                                   | Purpose                                               |
| --------------------- | ------------------------------------------ | ----------------------------------------------------- |
| `@subiza/core`        | browser apps                               | default entry point (re-exports `@subiza/core/embed`) |
| `@subiza/core/embed`  | browser apps                               | mount/control the hosted support widget               |
| `@subiza/core/client` | end-user apps (RN/Expo, browser, Node 18+) | headless customer chat client                         |
| `@subiza/core/server` | integrator backends only                   | mint end-user client tokens                           |

Framework packages such as `@subiza/react`, `@subiza/vue`, `@subiza/svelte`, `@subiza/solid`, and `@subiza/angular` build on the embed runtime; `@subiza/react-native` builds on the client.

## Install

```bash
npm install @subiza/core
# or: bun add @subiza/core / pnpm add @subiza/core / yarn add @subiza/core
```

## Vanilla browser usage

```ts
import { mountSubizaWidget } from '@subiza/core/embed'

const subiza = mountSubizaWidget({
  workspaceId: 'ws_...',
  apiUrl: 'https://api.your-domain.com',
  brandColor: '#1D4ED8',
  locale: 'en',
  onError(error) {
    console.error('Subiza failed to load', error)
  }
})

subiza.open()
subiza.close()
subiza.toggle()
subiza.update({ locale: 'fr' })
subiza.destroy()
```

The runtime loads `<apiUrl>/widget/loader.js` lazily and safely queues widget commands while that module is loading. It is a singleton by design: one visible Subiza widget is supported per page. Mounting again for the same workspace and API URL updates the active widget; mounting for a different workspace or API URL replaces it.

## Updating settings

`update` is a patch. Passing a key with `undefined` removes that override:

```ts
subiza.update({ brandColor: '#D6A829', locale: 'en' })
subiza.update({ brandColor: undefined }) // fall back to workspace branding
```

Identity changes should use `identify`, because they can create or merge a visitor session rather than merely changing display settings:

```ts
subiza.identify({
  userId: user.id,
  userHash: hashFromYourBackend,
  name: user.name,
  email: user.email
})
```

## Identity verification

`userHash` must be computed by **your backend** — never expose the workspace secret to browser code:

```ts
// server-side only
import { createHmac } from 'node:crypto'

const userHash = createHmac('sha256', WORKSPACE_HMAC_SECRET).update(userId).digest('hex')
```

## SSR behavior

The module does not touch `window` or `document` during evaluation. Calling `mountSubizaWidget` in a non-browser environment returns a no-op controller, so framework integrations can render safely on the server. Browser mounting is performed by framework lifecycle APIs or client-only application code.

## CSP

If you use a Content-Security-Policy, allow your API origin for `script-src` and `connect-src` (including its websocket scheme), plus `style-src`/`img-src` as needed, for example:

```text
connect-src 'self' https://api.your-domain.com wss://api.your-domain.com
```

## Headless client (`@subiza/core/client`)

A stateful end-user chat client for bespoke mobile and web inboxes. It owns session lifecycle (token acquisition, persistence, proactive renewal, 401 recovery), resource methods, the realtime socket protocol, and a headless conversation controller — everything a chat UI would otherwise hand-roll.

### Self-service sessions (anonymous or identified visitors)

```ts
import { createSubizaSession } from '@subiza/core/client'

const session = createSubizaSession({
  apiUrl: 'https://api.your-domain.com',
  workspaceId: 'ws_...',
  identity: {
    userId: user.id, // omit identity entirely for anonymous visitors
    userHash: hashFromYourBackend, // required when userId is set
    name: user.name,
    email: user.email
  },
  storage // optional: AsyncStorage on RN, localStorage in browsers, memory in Node by default
})

const info = await session.connect()
// → { contactId, conversationId, branding, messages, lastSeq, supportOnline, ... }
```

Visitor continuity: the visitor's `anonymousToken` is persisted through the storage adapter under a workspace-scoped key, so returning users keep their contact identity and history. Pass AsyncStorage on React Native; browsers default to localStorage.

### Externally-minted token sessions (bespoke integrations)

Your backend mints short-lived tokens for known contacts; the app never sees workspace credentials:

```ts
const session = createSubizaSession({
  apiUrl: 'https://api.your-domain.com',
  tokenProvider: async () => {
    // called initially and whenever the token needs renewal
    const res = await fetch('https://your-backend.example/subiza-token')
    return (await res.json()).token
  }
})
```

### Resources

```ts
await session.conversations.list()
await session.conversations.create({ bodyMarkdown: 'I need help', subject: 'Billing' })
await session.conversations.listMessages({ conversationId })
await session.messages.send({ conversationId, bodyMarkdown: 'hello', replyToEventId })
await session.attachments.upload({ file }) // Blob, or RN { uri, name, type }
await session.devices.registerPush({ platform: 'ios', pushToken })
await session.proactive.evaluate({ pageUrl, events: ['screen_view'] })
await session.csat.submit({ token, score: 5, comment })
```

Errors are typed: `SubizaApiError` (machine-readable `status`, server error body) and `SubizaNetworkError` (transport failure).

### Conversation controller

The headless chat state machine — initial load, realtime merge with dedupe/ordering, optimistic sends with failure marking and retry, typing indicators in both directions, read receipts, and polling fallback while the socket is down:

```ts
const controller = session.conversation() // follows the session's current conversation
const unsubscribe = controller.subscribe((state) => {
  // { messages, status, sending, error, typingActors, connected, supportOnline }
  render(state)
})

await controller.send({ bodyMarkdown: 'Hi!' })
controller.setTyping(true) // edge-triggered; auto-stops after 3s idle
controller.markRead() // deduped; call when the conversation is visible
controller.retryLocal(localId) // re-send a failed message
controller.discardLocal(localId) // or drop it
```

Pinning semantics for `session.conversation(input)`:

- omitted `conversationId` → follows the session's current conversation (safe to create before `connect()`; it binds lazily)
- `conversationId: 'conv_...'` → pinned to that conversation
- `conversationId: null` → pinned to "no conversation yet"; the first send creates one

### Token renewal

`sw1` tokens embed their expiry; the SDK decodes it client-side and renews at ~90% of TTL, with backoff retries on transient failure and a single renew-and-retry backstop on unexpected 401s. Self-service sessions renew through `/init`; external sessions through the token provider. `session.updateToken(token)` is the imperative escape hatch.

Always call `session.destroy()` when the session is done — it closes the socket, cancels renewal timers, and tears down controllers.

## Server helpers (`@subiza/core/server`)

Backend-only — **never** import this subpath into an end-user bundle:

```ts
import { mintClientToken } from '@subiza/core/server'

const { token, expiresInSeconds } = await mintClientToken({
  apiUrl: 'https://api.your-domain.com',
  workspaceId: 'ws_...',
  apiKey: process.env.SUBIZA_API_KEY!, // szk_ key with contacts:write scope
  contactId: 'cnt_...' // with or without the prefix
})
// hand `token` to the end-user app over your own authenticated channel
```

## License

Apache-2.0
