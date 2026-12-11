# @subiza/react

React SDK for embedding the [Subiza](https://subiza.xyz) support chat widget on any React or Next.js site.

## Install

```bash
npm install @subiza/react
# or: bun add @subiza/react / pnpm add @subiza/react / yarn add @subiza/react
```

## Usage

Wrap your app (or the layout) once. The widget loads lazily from your Subiza server and renders nothing visible until the launcher appears.

```tsx
import { SubizaProvider } from '@subiza/react'

export function App({ children }: { children: React.ReactNode }) {
  return (
    <SubizaProvider workspaceId="ws_..." apiUrl="https://api.your-domain.com">
      {children}
    </SubizaProvider>
  )
}
```

### Controlling the widget

```tsx
import { useSubiza } from '@subiza/react'

function HelpButton() {
  const { open, close, toggle } = useSubiza()
  return <button onClick={open}>Need help?</button>
}
```

### Optional appearance props

```tsx
const widget = (
  <SubizaProvider
    workspaceId="ws_..."
    apiUrl="https://api.your-domain.com"
    brandColor="#1D4ED8"
    locale="en"
    launcherText="Chat with us"
    greeting="Hi there 👋"
    quickPrompts={['Pricing', 'Bug report']}
    position="right"
    theme="auto"
  />
)
```

Prop changes (brand color, locale, launcher text, theme, ...) apply live without reloading the widget. Changing `workspaceId` or `apiUrl` remounts it cleanly.

## Authenticated visitors (identity verification)

Anonymous visitors work out of the box. To attach conversations to known users, your **backend** must compute an HMAC — never expose the workspace secret to the browser:

```ts
// server-side only
import { createHmac } from 'node:crypto'

const userHash = createHmac('sha256', WORKSPACE_HMAC_SECRET).update(userId).digest('hex')
```

Pass the result to the provider (or call `identify` later):

```tsx
const widget = (
  <SubizaProvider
    workspaceId="ws_..."
    apiUrl="..."
    userId={user.id}
    userHash={hash}
    name={user.name}
    email={user.email}
  />
)
```

## Next.js App Router

The package ships a `'use client'` boundary, so it can be imported directly from a client component. For `app/layout.tsx` (a server component), wrap it:

```tsx
// app/providers.tsx
'use client'
import { SubizaProvider } from '@subiza/react'

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SubizaProvider workspaceId="ws_..." apiUrl="https://api.your-domain.com">
      {children}
    </SubizaProvider>
  )
}
```

## How it loads

The provider delegates to `@subiza/core/embed`, which imports `<apiUrl>/widget/loader.js` (a strict-budget ~3.5 KB gzip loader) which paints the launcher immediately and lazy-loads the chat bundle on first interaction — or pre-warms it only for returning/identified visitors. Unmounting the provider tears down the websocket, timers, listeners, and DOM; remounting recreates everything cleanly, so it's safe with React StrictMode and SPA navigation.

### CSP

If you use a Content-Security-Policy, allow your API origin for `script-src`, `connect-src` (including its websocket scheme), and `style-src`/`img-src` as needed, e.g. `connect-src 'self' https://api.your-domain.com wss://api.your-domain.com`.

## License

Apache-2.0
