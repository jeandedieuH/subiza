# @subiza/vue

Vue 3 SDK for embedding the Subiza support chat widget.

The component is a thin, SSR-safe lifecycle wrapper around the hosted widget loader. It does not bundle or reimplement the widget UI.

## Install

```bash
npm install @subiza/vue
# or
bun add @subiza/vue
```

Vue 3.3 or later is a peer dependency.

## Usage

Place `SubizaWidget` around the part of your application that should be able to control the widget. It renders its slot without adding wrapper markup.

```vue
<script setup lang="ts">
import { SubizaWidget } from '@subiza/vue'
</script>

<template>
  <SubizaWidget workspace-id="ws_..." api-url="https://api.example.com">
    <RouterView />
  </SubizaWidget>
</template>
```

Use the composable from a descendant component:

```vue
<script setup lang="ts">
import { useSubiza } from '@subiza/vue'

const subiza = useSubiza()
</script>

<template>
  <button type="button" @click="subiza.open()">Open support chat</button>
</template>
```

Available controls match the currently supported hosted-loader surface:

```ts
subiza.open()
subiza.close()
subiza.toggle()
subiza.identify({ userId, userHash, name, email, attributes })
```

## Reactive settings

Appearance and behavior props can be reactive. Changes are patched into the active widget; clearing a prop removes that setting.

```vue
<SubizaWidget
  workspace-id="ws_..."
  api-url="https://api.example.com"
  :locale="currentLocale"
  :brand-color="brandColor"
  theme="auto"
  position="right"
/>
```

Changing `workspaceId` or `apiUrl` replaces the widget session. One visible Subiza widget is supported per page.

## Verified users

Pass `userId` and the server-generated `userHash` to identify a verified user:

```vue
<SubizaWidget
  workspace-id="ws_..."
  api-url="https://api.example.com"
  :user-id="user.id"
  :user-hash="user.subizaHash"
  :email="user.email"
  :name="user.name"
/>
```

Never generate identity hashes in the browser. Generate them on your server with the workspace identity secret.

## SSR and Nuxt

The component is safe to render during server-side rendering: mounting starts only in the client lifecycle, and no browser globals are touched while the module is evaluated. In Nuxt, use it in a client-aware layout or page as you would other browser-integrated components; no plugin registration is required.

## Supported surface

This package intentionally exposes only the hosted widget's current public capabilities. It does not provide unread-count events, widget state events, multi-widget instances, or headless chat APIs.
