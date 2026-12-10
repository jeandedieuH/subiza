# Subiza

High-performance, ultra-lightweight, AI-native, and self-hostable customer support platform.

See [main-development-plan.md](./main-development-plan.md) for the complete architectural blueprint and `M0`–`M7` milestone roadmap.

## Quick Start (Docker Compose — 2 Containers)

```bash
cp .env.example .env   # then set SUBIZA_ENCRYPTION_KEY + BETTER_AUTH_SECRET (see guide)
docker compose -f deploy/docker-compose.yml up -d
```

Open `http://localhost:3000` to run the First-Run Setup Wizard.

The compose stack pulls the prebuilt multi-arch image `ghcr.io/jeandedieuh/subiza`
(published from release tags; no local build needed). For the full self-hosting
guide — platform templates (Dokploy/Coolify/Railway/Fly), version pinning, upgrades,
backups and restore, custom help-center domains, troubleshooting — see
[`deploy/SELFHOSTING.md`](deploy/SELFHOSTING.md).

## Managed Cloud Domains

- Landing/marketing site: `https://subiza.xyz`
- Platform app and public API/auth origin: `https://app.subiza.xyz`
- Managed-cloud admin dashboard: `https://admin.subiza.xyz`
- Documentation: `https://docs.subiza.xyz`

Self-hosted deployments can override these hosts with `APP_URL`, `PLATFORM_URL`, and `ADMIN_URL`; marketing links use the `VITE_*` variables documented in `apps/marketing/.env.example`.

## Local Development (Bun + Turborepo)

```bash
bun install
cp .env.example .env

# Start Postgres 17 (pgvector) if running DB in Docker:
docker compose -f deploy/docker-compose.yml up -d subiza-db

# Run migrations, then launch the API + platform dev servers together
bun run db:migrate
bun run dev

# Or launch individual apps:
bun run dev:server
bun run dev:platform
bun run dev:marketing
```

Turborepo orchestrates workspace tasks and caches build, lint, typecheck, and codegen results in `.turbo`. Tests always execute because some suites depend on external database state. Use the scoped scripts (`build:widget`, `build:marketing`, and `check:widget-size`) when working on a single surface. Turborepo runs in strict environment-variable mode, so new environment variables that affect a task must be declared in `turbo.json` or the relevant package-level `turbo.json`.

## Verification Commands

```bash
bun run lint
bun run typecheck
bun run test
bun run test:rls
bun run build
```

## Live E2E Smoke Tests

With Postgres running and `.env` present, `bun run test:e2e` starts an isolated API server on port `3100` and runs Playwright against it. The runner explicitly allows loopback MCP endpoints only in that disposable server because the spec's mock MCP server listens on `127.0.0.1`.

To target an already-running server instead, set `E2E_BASE_URL` before running the command. That server must include `127.0.0.1` in `SUBIZA_SSRF_ALLOWLIST` for the MCP approval test.

## CLI (`@subiza/cli`)

The `subiza` CLI lives in `apps/cli` and is the operational entrypoint for self-hosters:

```bash
bun apps/cli/src/index.ts doctor                  # validate env, database, pg tooling, storage
bun apps/cli/src/index.ts dev                     # start the local dev environment
bun apps/cli/src/index.ts db backup               # pg_dump custom-format backup
bun apps/cli/src/index.ts db restore --file <dump> --yes
bun apps/cli/src/index.ts docs push ./docs        # sync markdown docs-as-code into the Help Center
bun apps/cli/src/index.ts workflows sync ./workflows --prune
bun apps/cli/src/index.ts import intercom --file export.json --wait
bun apps/cli/src/index.ts import chatwoot --api-token <tok> --account-id <id>
```

API commands authenticate with workspace API keys (`szk_…`): pass `--url`, `--workspace`,
`--key` or set `SUBIZA_API_URL`, `SUBIZA_WORKSPACE_ID`, `SUBIZA_API_KEY`. The key needs the
`knowledge:write`, `workflows:manage` or `imports:manage` scope respectively.

`docs push` reads an optional `subiza.docs.yml` in the docs folder (collection slug, title,
visibility) and YAML frontmatter in each markdown file (`title`, `slug`, `status`, `locale`).
Syncs are idempotent: articles key off their file path, workflows off their name, and
`--prune` disables workflows that no longer exist locally instead of deleting history.

## Migration importers (Intercom / Chatwoot)

`POST /api/v1/public/workspaces/:workspaceId/imports` accepts either a JSON export
(`sourceType: "json"`) or live provider API credentials (`sourceType: "api"`). Imports run as
resumable `pg-boss` jobs: contacts upsert by provider identity or email, conversations map
through `external_thread_links`, messages dedupe by external message ID, and KB articles key
off collection slug + article slug — so re-running an import never duplicates data.

## Scale-out topology

Single-node default uses Postgres `LISTEN/NOTIFY`. For multi-node deployments, split roles
and switch the fan-out driver:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.scale.yml up -d
```

- `SUBIZA_ROLE=web` serves HTTP/WebSocket (horizontally scalable behind Caddy)
- `SUBIZA_ROLE=worker` runs pg-boss jobs, IMAP polling and migration imports
- `PUBSUB_DRIVER=valkey` + `VALKEY_URL` fan realtime events out across nodes
- `STORAGE_DRIVER=s3` is required once more than one node handles uploads

One-click templates: `deploy/coolify/`, `deploy/dokploy/`, `deploy/railway/`, `deploy/fly/`.
Nightly backup recipe: `deploy/backup/pg-dump-s3.sh` (pg_dump → gzip → S3 with retention pruning).

## Managed cloud deployment (Subiza Cloud)

The managed cloud (marketing site + platform/API + admin dashboard) deploys as one Dokploy
compose project: `deploy/dokploy/docker-compose.cloud.yml`, with frontend images built from
`Dockerfile.marketing` / `Dockerfile.admin`. Full cockpit checklist, environment reference,
and payment-activation guide: [deploy/dokploy/CLOUD.md](deploy/dokploy/CLOUD.md).

## Load benchmarks

`tests/load/widget-soak.js` is the k6 target benchmark: 10,000 concurrent idle realtime
connections plus 200 widget messages/second on a 2 vCPU / 2 GB VPS. See
[tests/load/README.md](tests/load/README.md). A reduced-scale smoke gate runs on release tags
via `.github/workflows/release-benchmark.yml`.

## Enterprise (`/ee`) isolation

The core is fully Apache-2.0-licensed and never statically depends on the optional commercial
`/ee` module. Enterprise plugins load dynamically only when `SUBIZA_LICENSE_KEY` is set and an
`ee/` module is present; `apps/server/src/__tests__/ee-isolation.test.ts` enforces that
boundary in CI.
