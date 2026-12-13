# @subiza/solid

Solid SDK for embedding the Subiza support chat widget.

The component is a thin, SSR-safe lifecycle wrapper around the hosted widget loader. It does not bundle or reimplement the widget UI.

## Install

```bash
npm install @subiza/solid
# or
bun add @subiza/solid
```

`solid-js` 1.8 or later is a peer dependency.

## Usage

Place `SubizaWidget` around the part of your application that should be able to control the widget. It renders its children without adding wrapper markup.

```tsx
import { SubizaWidget } from '@subiza/solid'

export default function App(props: { children?: unknown }) {
  return (
    <SubizaWidget workspaceId="ws_..." apiUrl="https://api.example.com">
      {props.children}
    </SubizaWidget>
  )
}
```

Use the composable from a descendant component:

```tsx
import { useSubiza } from '@subiza/solid'

function SupportButton() {
  const subiza = useSubiza()
  return <button onClick={() => subiza.toggle()}>Support</button>
}
```

## Props

| Prop           | Type                          | Notes                                        |
| -------------- | ----------------------------- | -------------------------------------------- |
| `workspaceId`  | `string`                      | required                                     |
| `apiUrl`       | `string`                      | required — your Subiza API base URL          |
| `brandColor`   | `string`                      | hex color for the widget theme               |
| `locale`       | `string`                      | e.g. `en`, `fr`, `rw`                        |
| `userId`       | `string`                      | verified-identity user id (needs `userHash`) |
| `userHash`     | `string`                      | HMAC-SHA256 of `userId`, minted server-side  |
| `name`         | `string`                      | display name                                 |
| `email`        | `string`                      | contact email                                |
| `attributes`   | `Record<string, unknown>`     | custom contact attributes                    |
| `theme`        | `'auto' \| 'light' \| 'dark'` |                                              |
| `position`     | `'right' \| 'left'`           | launcher position                            |
| `greeting`     | `string`                      | header greeting                              |
| `subtitle`     | `string`                      | header subtitle                              |
| `quickPrompts` | `string[]`                    | suggested conversation starters              |
| `voiceNotes`   | `boolean`                     | enable voice notes                           |
| `sound`        | `boolean`                     | enable notification sounds                   |
| `launcherText` | `string`                      | launcher label                               |

## Reactivity semantics

- Props are fine-grained reactive: changing any updatable prop (everything except `workspaceId`/`apiUrl`) calls `update()` on the live widget.
- Changing `workspaceId` or `apiUrl` remounts the widget session entirely — the hosted loader supports only one visible widget per page.
- When `userId` and `userHash` are both present, the component identifies the visitor automatically, deduplicated per distinct identity payload.
- Everything is SSR-safe: effects never run on the server, so the embed only mounts in the browser.

## Controls

`useSubiza()` returns `{ open, close, toggle, identify }` and must be called within a `SubizaWidget` tree — it throws otherwise.
