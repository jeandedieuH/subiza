# @subiza/react-native

React Native / Expo SDK for the [Subiza](https://subiza.xyz) support chat platform: the headless session client (re-exported from `@subiza/core/client`), a ready-made chat sheet UI with realtime updates, typing indicators and read receipts, and push-notification registration helpers.

## Install

```bash
npm install @subiza/react-native
# or: bun add / pnpm add / yarn add / npx expo install
```

Peer dependencies: `react` and `react-native` (already present in every RN/Expo app). `expo-notifications` is optional and only needed for push registration.

## Creating a session

```tsx
import { createSubizaSession } from '@subiza/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'

const session = createSubizaSession({
  apiUrl: 'https://api.your-domain.com',
  workspaceId: 'ws_...',
  identity: {
    userId: user.id, // omit identity entirely for anonymous visitors
    userHash: hashFromYourBackend, // required when userId is set — see HMAC below
    name: user.name,
    email: user.email
  },
  storage: AsyncStorage // persists visitor continuity across launches
})
```

Passing a storage adapter (AsyncStorage, or any object with `getItem`/`setItem`/`removeItem`) lets returning visitors keep their contact identity and conversation history. The SDK decodes token expiry itself and renews sessions proactively — your app never handles token refresh.

`createSubizaSession` and all its types are re-exported from [`@subiza/core/client`](../sdk-core/README.md), which documents the full resource surface (`session.conversations`, `session.messages`, `session.attachments`, `session.devices`, `session.proactive`, `session.csat`), externally-minted token sessions for bespoke integrations, and the headless conversation controller you can use to build fully custom chat UIs.

### Identity verification (HMAC)

`userHash` must be computed by **your backend** — never ship the workspace secret in the app binary:

```ts
// server-side only
import { createHmac } from 'node:crypto'

const userHash = createHmac('sha256', WORKSPACE_HMAC_SECRET).update(userId).digest('hex')
```

## Chat sheet UI

```tsx
import { useEffect, useState } from 'react'
import { Button } from 'react-native'
import { SubizaChatSheet } from '@subiza/react-native/chat-sheet'

function SupportScreen({ session }) {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <Button title="Support" onPress={() => setVisible(true)} />
      <SubizaChatSheet
        session={session}
        visible={visible}
        onClose={() => setVisible(false)}
        brandColor="#1D4ED8"
      />
    </>
  )
}
```

The sheet renders the session's current conversation and includes, out of the box:

- realtime delivery over the widget socket with automatic reconnect and polling fallback
- optimistic sends with pending/failed states and inline retry
- typing indicators in both directions (the support team sees the visitor typing)
- read receipts (`✓` sent, `✓✓` delivered, `✓✓` highlighted once read)
- attachments through the host-owned `onPickAttachments` callback — so it works in both Expo and bare React Native apps without forcing picker dependencies on you

Optional props:

- `conversationId` — omit to follow the session's current conversation (the common single-inbox case), pass a string to pin a specific conversation, or `null` to always start a fresh one
- `onPickAttachments` — async callback returning `Blob`s or `{ uri, name, type }` file objects from your picker of choice

## Push notifications (Expo)

```tsx
import * as Notifications from 'expo-notifications'
import { Platform } from 'react-native'
import { useSubizaPushRegistration } from '@subiza/react-native'

function usePush(session) {
  return useSubizaPushRegistration({
    session,
    notifications: Notifications,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    projectId: '<your-eas-project-id>',
    enabled: Boolean(session) // e.g. gate on user consent
  })
}
```

The hook dedupes registrations per session and reports `status` (`idle | registering | registered | permission-denied | error`). For non-hook usage, `registerExpoPushDevice({ session, notifications, platform, ... })` performs the same permission → token → registration flow imperatively.

## Errors

API failures throw `SubizaApiError` with a machine-readable `status` and the server's error body; transport failures throw `SubizaNetworkError`. Both are exported from the package root.

## License

Apache-2.0
