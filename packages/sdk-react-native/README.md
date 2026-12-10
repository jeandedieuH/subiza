# @subiza/react-native

React Native / Expo SDK for the [Subiza](https://subiza.xyz) support chat platform: a typed API client, a ready-made chat sheet UI with realtime updates, and push-notification registration helpers.

## Install

```bash
npm install @subiza/react-native
# or: bun add / pnpm add / yarn add / npx expo install
```

Peer dependencies: `react` and `react-native` (already present in every RN/Expo app). `expo-notifications` is optional and only needed for push registration.

## API client

```ts
import { createSubizaMobileClient } from '@subiza/react-native'

const client = createSubizaMobileClient({ apiUrl: 'https://api.your-domain.com' })

const session = await client.initWidgetSession({
  workspaceId: 'ws_...',
  userId: user.id, // optional; omit for anonymous visitors
  userHash: hash, // required when userId is set — see HMAC below
  name: user.name,
  email: user.email
})
// → { sessionToken, anonymousToken, conversationId, messages, branding, ... }
```

Store `anonymousToken` (e.g. in `expo-secure-store` or AsyncStorage) and pass it back on the next launch so returning visitors keep their conversation history.

The client also exposes `listWidgetMessages`, `sendWidgetMessage`, `uploadWidgetAttachment`, and `registerPushDevice` — all fully typed.

### Identity verification (HMAC)

`userHash` must be computed by **your backend** — never ship the workspace secret in the app binary:

```ts
// server-side only
import { createHmac } from 'node:crypto'

const userHash = createHmac('sha256', WORKSPACE_HMAC_SECRET).update(userId).digest('hex')
```

## Chat sheet UI

```tsx
import { SubizaChatSheet } from '@subiza/react-native/chat-sheet'

function SupportScreen({ session, client }) {
  const [visible, setVisible] = useState(false)
  return (
    <>
      <Button title="Support" onPress={() => setVisible(true)} />
      <SubizaChatSheet
        client={client}
        widgetToken={session.sessionToken}
        conversationId={session.conversationId}
        visible={visible}
        onClose={() => setVisible(false)}
        brandColor="#1D4ED8"
      />
    </>
  )
}
```

The sheet connects to the live websocket, falls back to polling, and supports attachments through the host-owned `onPickAttachments` callback — so it works in both Expo and bare React Native apps without forcing picker dependencies on you.

## Push notifications (Expo)

```tsx
import * as Notifications from 'expo-notifications'
import { useSubizaPushRegistration } from '@subiza/react-native'

function usePush(client: SubizaMobileClient, widgetToken: string | null) {
  return useSubizaPushRegistration({
    client,
    notifications: Notifications,
    widgetToken,
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    projectId: '<your-eas-project-id>'
  })
}
```

The hook dedupes registrations and reports `status` (`idle | registering | registered | permission-denied | error`).

## License

Apache-2.0
