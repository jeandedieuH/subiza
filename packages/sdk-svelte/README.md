# @subiza/svelte

Svelte 5 SDK for embedding the Subiza support chat widget.

The component is a thin, SSR-safe lifecycle wrapper around the hosted widget loader. It does not bundle or reimplement the widget UI.

## Install

```bash
npm install @subiza/svelte
# or
bun add @subiza/svelte
```

Svelte 5 or later is a peer dependency.

## Usage

Place `SubizaWidget` around the part of your application that should be able to control the widget. It renders its children without adding wrapper markup.

```svelte
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { SubizaWidget } from '@subiza/svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<SubizaWidget workspaceId="ws_..." apiUrl="https://api.example.com">
  {@render children?.()}
</SubizaWidget>
```

Use `getSubiza()` from a descendant component during component initialization:

```svelte
<script lang="ts">
  import { getSubiza } from '@subiza/svelte'

  const subiza = getSubiza()
</script>

<button type="button" onclick={() => subiza.open()}>Open support chat</button>
```

Available controls match the currently supported hosted-loader surface:

```ts
subiza.open()
subiza.close()
subiza.toggle()
subiza.identify({ userId, userHash, name, email, attributes })
```

## Reactive settings

Props can be reactive Svelte state. Changes are patched into the active widget; setting a prop back to `undefined` removes that setting.

```svelte
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { SubizaWidget } from '@subiza/svelte'

  let { children }: { children?: Snippet } = $props()
  let locale = $state('en')
  let brandColor = $state('#D6A829')
</script>

<SubizaWidget
  workspaceId="ws_..."
  apiUrl="https://api.example.com"
  {locale}
  {brandColor}
  theme="auto"
  position="right"
>
  {@render children?.()}
</SubizaWidget>
```

Changing `workspaceId` or `apiUrl` replaces the widget session. One visible Subiza widget is supported per page.

## Verified users

Pass `userId` and the server-generated `userHash` to identify a verified user:

```svelte
<SubizaWidget
  workspaceId="ws_..."
  apiUrl="https://api.example.com"
  userId={user.id}
  userHash={user.subizaHash}
  email={user.email}
  name={user.name}
>
  {@render children?.()}
</SubizaWidget>
```

Never generate identity hashes in the browser. Generate them on your server with the workspace identity secret.

## SSR and SvelteKit

The component is safe to render during server-side rendering: widget mounting runs in client-only effects, and no browser globals are touched while the module is evaluated. It can be used in a SvelteKit layout or page without a client-only wrapper.

## Supported surface

This package intentionally exposes only the hosted widget's current public capabilities. It does not provide unread-count events, widget state events, multi-widget instances, or headless chat APIs.
