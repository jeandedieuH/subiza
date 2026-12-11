# @subiza/core

Framework-agnostic core primitives for [Subiza](https://subiza.xyz) customer-facing SDKs.

The currently supported entry point is `@subiza/core/embed`, a dependency-free browser runtime for mounting and controlling the hosted Subiza support widget. Framework packages such as `@subiza/react`, `@subiza/vue`, and `@subiza/svelte` build on this runtime.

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

## License

Apache-2.0
