# Subiza

High-performance, ultra-lightweight, AI-native, and self-hostable customer support platform.

See [main-development-plan.md](./main-development-plan.md) for the complete architectural blueprint and `M0`–`M7` milestone roadmap.

## Quick Start (Docker Compose — 2 Containers)

```bash
cp .env.example .env
docker compose -f deploy/docker-compose.yml up -d --build
```

Open `http://localhost:3000` to run the First-Run Setup Wizard.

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
