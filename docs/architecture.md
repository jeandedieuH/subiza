# Subiza architecture

Subiza is a TypeScript monorepo for a self-hostable, AI-native customer support platform. The release architecture favors a small operational footprint: one application image plus PostgreSQL for the default single-node deployment.

## Repository layout

```text
apps/
  server/        Bun + Elysia API, realtime gateway, workers, SSR/static serving
  platform/      React agent inbox and workspace UI
  widget/        lightweight Preact/Shadow DOM customer widget
  marketing/     static marketing site
  admin/         managed-cloud administration UI
  cli/           source-available operations CLI
  mobile-agent/  Expo mobile agent app (experimental)
packages/
  db/            Drizzle schema, migrations, RLS helpers
  auth/          authentication and secret-encryption helpers
  ai/            AI providers, routing, traces, MCP support
  channels/      email/chat/channel integrations
  kb/            knowledge and retrieval helpers
  workflows/     workflow validation/execution helpers
  shared/        shared types, schemas, design tokens
  sdk-react*/    experimental client SDK source
ee/              source-available enterprise module, separately licensed
deploy/          Docker Compose and platform deployment templates
```

## Runtime shape

The default self-hosted deployment has two primary containers:

1. `subiza-app` — Bun runtime serving the API, platform UI, widget statics, realtime endpoints, background jobs, and migrations.
2. `subiza-db` — PostgreSQL 19 with pgvector.

Optional pieces include a TLS reverse proxy, backup sidecar, S3-compatible object storage, and Valkey pub/sub for multi-node fan-out.

## Data plane

PostgreSQL is deliberately used for several responsibilities:

- relational workspace and conversation state through Drizzle migrations
- row-level security tenant isolation with a non-superuser runtime role
- pgvector embeddings and hybrid retrieval
- pg-boss durable background jobs
- LISTEN/NOTIFY realtime fan-out on a single node

This reduces the minimum self-hosting footprint. Horizontal scale-out is a deliberate migration documented in `deploy/SELFHOSTING.md`, not a casual toggle.

## Trust boundaries

- The runtime database role is non-superuser and subject to row-level security.
- Channel credentials, AI provider keys, and integration secrets are encrypted at rest using tenant-bound AES-256-GCM envelope encryption.
- Outbound URL-dependent features are constrained by SSRF controls and `SUBIZA_SSRF_ALLOWLIST`.
- The enterprise `/ee` module is loaded dynamically only when `SUBIZA_LICENSE_KEY` is present; the core has no static dependency on `/ee`.

## Licensing boundary

Everything outside the top-level `ee/` directory is Apache-2.0. Files inside `ee/` are source-available enterprise software under `ee/LICENSE`. This licensing distinction is intentional and must be preserved when adding features.

## Verification posture

The quality bar for release work is:

- Biome formatting/linting and design-token checks
- TypeScript typechecking across workspaces
- Bun unit/integration tests
- PostgreSQL RLS integration tests
- production build and widget-size check
- Docker image build verification
- clean Docker Compose configuration and smoke test

The k6 benchmark suite exists as a release-gate work in progress. Performance numbers should be described as targets unless verified for the specific release being documented.
