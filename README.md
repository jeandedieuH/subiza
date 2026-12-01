# Subiza

High-performance, ultra-lightweight, AI-native, and self-hostable customer support platform.

See [main-development-plan.md](./main-development-plan.md) for the complete architectural blueprint and `M0`–`M7` milestone roadmap.

## Quick Start (Docker Compose — 2 Containers)

```bash
cp .env.example .env
docker compose -f deploy/docker-compose.yml up -d --build
```

Open `http://localhost:3000` to run the First-Run Setup Wizard.

## Local Development (Bun Workspaces)

```bash
bun install
cp .env.example .env

# Start Postgres 17 (pgvector) if running DB in Docker:
docker compose -f deploy/docker-compose.yml up -d subiza-db

# Run migrations and launch API + platform dev servers
bun run db:migrate
bun run dev:server
bun run dev:platform
```

## Verification Commands

```bash
bun run lint
bun run typecheck
bun test
bun run test:rls
bun run build
```
