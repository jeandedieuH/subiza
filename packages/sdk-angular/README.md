# @subiza/angular

Angular SDK for embedding the Subiza support chat widget.

The component is a thin, SSR-safe lifecycle wrapper around the hosted widget loader. It does not bundle or reimplement the widget UI. Signal-era Angular only: standalone components, `input()` signals, no NgModules — Angular **17.1 or later** is required (the peer floor comes from the compiled output's `minVersion`, not preference).

## Install

```bash
npm install @subiza/angular
# or
bun add @subiza/angular
```

## Usage

Place `subiza-widget` around the part of your application that should be able to control the widget. It projects its content without adding visible markup.

```ts
import { Component } from '@angular/core'
import { RouterOutlet } from '@angular/router'
import { SubizaWidget } from '@subiza/angular'

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, SubizaWidget],
  template: `
    <subiza-widget workspaceId="ws_..." apiUrl="https://api.example.com">
      <router-outlet />
    </subiza-widget>
  `
})
export class AppComponent {}
```

Control the widget from any descendant by injecting `SUBIZA_CONTROLS`:

```ts
import { Component, inject } from '@angular/core'
import { SUBIZA_CONTROLS } from '@subiza/angular'

@Component({
  selector: 'support-button',
  standalone: true,
  template: `<button (click)="subiza.toggle()">Support</button>`
})
export class SupportButtonComponent {
  protected readonly subiza = inject(SUBIZA_CONTROLS)
}
```

## Inputs

All inputs are signal inputs — bind them reactively and the widget follows.

| Input          | Type                          | Notes                                        |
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

- Changing any updatable input (everything except `workspaceId`/`apiUrl`) calls `update()` on the live widget.
- Changing `workspaceId` or `apiUrl` remounts the widget session entirely — the hosted loader supports only one visible widget per page.
- When `userId` and `userHash` are both present, the component identifies the visitor automatically, deduplicated per distinct identity payload.
- SSR-safe: the embed runtime no-ops without `window`.

## Architecture note

All behavioral rules (remount keys, update forwarding, identify dedupe, teardown ordering) live in a framework-agnostic `SubizaEmbedLifecycle` state machine that is unit-tested without Angular's TestBed; the component is a thin reactive adapter over it. The tests run with `bun test` like every other package in the monorepo.

## Publishing

Angular libraries publish their built `dist` output (`npm publish dist` or `bun publish --cwd dist`), where `scripts/prepare-dist.mjs` resolves `@subiza/core`'s concrete semver range and copies `LICENSE`.
