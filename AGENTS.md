<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

## Repo-specific toolchain notes

- **Biome is the formatter and primary linter** (`bun run lint:repo`, `bun run format`). `vp check` skips its format step (`check.fmt: false` in `vite.config.ts`); the `fmt` block only exists so standalone `vp fmt` output matches Biome style.
- **Tests do not run on Vitest.** Unit tests use `bun:test` (`turbo run test`), e2e uses Playwright (`bun run test:e2e`). `vp test` only picks up files named `*.vitest.test.ts` — an opt-in convention until Vitest is deliberately adopted.
- **Turbo remains the task orchestrator** (`turbo run dev/build/test/typecheck`). `vp run` does not read `turbo.json`; use the root `bun run` scripts.
- Type-aware linting (`vp check`) covers root scripts and e2e tests through the root `tsconfig.json`; package tests are covered by their package tsconfigs — keep test files inside tsconfig `include` patterns or type-aware lint errors appear.
- **Svelte SDK toolchain exception**: `packages/sdk-svelte` intentionally uses package-local TypeScript 6.x because `@sveltejs/package`/`svelte-check` do not support the repo-wide TypeScript 7.0 toolchain yet. Its Bun tests need `--conditions=browser` so the `svelte` package resolves the client runtime rather than the server runtime.
- **Published SDKs must never depend on private workspace packages at runtime.** `@subiza/shared` (and `@subiza/auth`, `@subiza/db`, …) are `private: true` and will never exist on npm, so a runtime import from `sdk-core`/`sdk-react`/`sdk-vue`/`sdk-svelte`/`sdk-react-native` would break consumers. If an SDK needs logic that lives in a private package, copy the minimal subset into the SDK with a "mirror this" comment (see `packages/sdk-react-native/src/brand-contrast.ts`) or move the logic into a publishable package. Lint, tests, and `pack --dry-run` do NOT catch this — verify with `grep -o "@subiza/[a-z-]*" dist/*.mjs` before publishing.
- **Server tsconfig has no DOM lib**: `RequestInfo`/`RequestInit` etc. are unavailable in `apps/server` typecheck; use portable types (`string | URL | Request`) in fetch-shaping test helpers there.
- **Biome forbids non-null assertions (`!`)** repo-wide; in tests use the `must()`/`jsonOf()` helpers in `packages/sdk-core/src/__tests__/client-test-utils.ts` instead of `?.` chains that biome's `noUnsafeOptionalChaining` also rejects.
- **Widget-token id-format trap**: `/api/v1/widget/init` returns public ids (`conv_…`/`cnt_…` prefixes) but the embedded token claims carry raw UUIDs, and `/client-tokens` strips prefixes itself. Contract-test token minting must pass the raw-UUID contact id, exactly like `packages/auth` does.

## Native & web-framework SDK notes

The monorepo carries five SDKs that do not participate in the Bun/Turbo toolchain the same way, plus two thin web-framework wrappers that do:

- **Verification commands per SDK**:
  - `packages/sdk-solid`, `packages/sdk-angular`: standard `turbo run test/typecheck/build` (part of the workspace). Solid tests need `--conditions=browser` (same trap as Svelte — otherwise `solid-js/web` resolves its server build). Angular pins package-local TypeScript 6.x because Angular 22 requires it while the repo runs TS 7 — same exception pattern as sdk-svelte.
  - `packages/sdk-flutter`: `flutter analyze` + `flutter test` in the package dir (Flutter SDK installed locally, `subosito/flutter-action` in CI).
  - `packages/sdk-kotlin`: `bash gradlew :sdk:testDebugUnitTest` in the package dir. Needs an Android SDK — `local.properties` with `sdk.dir` using FORWARD slashes (backslashes get eaten by properties parsing) or the `ANDROID_HOME` env var. CI uses the ubuntu image's preinstalled Android SDK.
  - `packages/sdk-swift`: **cannot compile on Windows at all** — verification is `swift build` + `swift test` on the macos-latest CI job only. Treat the shared fixtures as the contract and mirror passing Kotlin/Flutter behavior exactly when editing.
- **The protocol contract is shared**: `packages/sdk-core/PROTOCOL.md` is the normative spec and `packages/sdk-core/contract/fixtures/*.json` are the language-neutral wire fixtures. Every native test suite (Flutter/Kotlin/Swift) serves them through a real localhost HTTP+WebSocket harness. When the server protocol changes, update the fixtures and all four implementations together. Fixture paths from test harnesses: `packages/sdk-flutter` resolves `../sdk-core/contract/fixtures` (one level up, not two).
- **Native SDK dependency policy**: Flutter is zero-dependency (`dart:io` only, widgets-only chat sheet — deliberately NO `package:flutter/material.dart`, which Flutter 3.47+ deprecates); Kotlin deliberately takes OkHttp + Compose only (Android has no framework WebSocket client); Swift is zero-dependency (URLSession + Network.framework harness). Do not add runtime dependencies without a documented reason.
- **Xcode/SPM distribution trap**: SPM remote dependencies require `Package.swift` at a repo root, so `packages/sdk-swift` is consumed by path during monorepo development; publishing means extracting it to a mirror repo.

## Deployment architecture notes

- **Two deployment shapes exist**: the self-hoster template (`deploy/dokploy/docker-compose.yml`, single app+db) and the managed cloud (`deploy/dokploy/docker-compose.cloud.yml` + `CLOUD.md` runbook: marketing + platform/API + admin + backup sidecar). Keep them separate.
- **`/ee` is runtime-loaded TypeScript**, not compiled: the bundled server imports `ee/src/index.ts` at runtime when `SUBIZA_LICENSE_KEY` is present. `ee/` must never gain runtime value-imports from workspace packages or npm — only type imports, node builtins, and relative modules (the runtime image has no `node_modules`).
- **Marketing deploys as static files** (nginx, `Dockerfile.marketing`) because every page is prerendered and there are no server functions. If `createServerFn` or API routes are ever added to `apps/marketing`, the image must switch to running `dist/server/server.js` under Bun.
- **Marketing global CSS must use a side-effect import** (for example `import '@/styles/globals.css'`) so TanStack Start uses the client-build manifest. Do not import global CSS with `?url`; the server build can hash it differently from the emitted client asset. `bun run build` validates that every prerendered `/assets/...` reference exists.
- **`VITE_*` vars are compile-time** in all frontend apps — changing them means a rebuild; they are threaded through turbo strict env mode, so new ones must be declared in the app's `turbo.json`.
