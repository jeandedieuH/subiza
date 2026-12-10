# Subiza

**Self-hostable, AI-native customer support for teams that want speed, transparency, and zero lock-in.**

[![CI](https://github.com/jeandedieuH/subiza/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jeandedieuH/subiza/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/jeandedieuH/subiza?include_prereleases)](https://github.com/jeandedieuH/subiza/releases)
[![Core license](https://img.shields.io/badge/core%20license-Apache--2.0-blue)](./LICENSE)
[![Docker image](https://img.shields.io/badge/ghcr.io-subiza-blue?logo=docker)](https://github.com/jeandedieuH/subiza/pkgs/container/subiza)

> **Status: v0.1.0 public beta.** Subiza is usable for evaluation and early adopters, but it is not yet a stability or backward-compatibility guarantee. Pin production deployments to exact image tags and back up before upgrading.

![Subiza agent inbox preview](.github/assets/inbox-preview.png)

## What is Subiza?

Subiza is an open-core customer support platform built around a fast agent inbox, a lightweight embeddable widget, transparent AI automation, and a simple PostgreSQL-centered deployment model.

It is designed for product and engineering teams that want Intercom-like capabilities without giving up infrastructure control, data ownership, or AI cost visibility.

## Why teams use it

- **Own the deployment:** run the core platform on your own infrastructure with Docker Compose and PostgreSQL.
- **Avoid per-seat pressure:** the self-hosted core does not charge per agent seat.
- **Use AI transparently:** bring your own model providers, inspect traces, and apply server-side guardrails to sensitive tool execution.
- **Keep the footprint simple:** the default single-node topology uses one application container and PostgreSQL 19 + pgvector — no required Redis, Elasticsearch, or ClickHouse.
- **Migrate deliberately:** backup, restore, upgrade, importer, docs, and workflow tooling are part of the operational design rather than afterthoughts.

## Feature overview

| Area            | What is included                                                                                                                     |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Agent inbox     | realtime timelines, public replies, internal notes, assignment, labels, presence, keyboard-oriented triage, rich composer            |
| Customer widget | Preact + Shadow DOM, host-style isolation, lazy loading, RTL support, identity verification, CI-enforced size budget                 |
| AI and MCP      | BYOK provider configuration, retrieval workflows, AI traces, MCP tool execution, human approval policies, server-side Zod guardrails |
| Channels        | widget, email, Slack, Discord, WhatsApp, API/webhooks, and engineering-issue synchronization foundations                             |
| Help center     | knowledge base and public help-center foundations, Markdown workflows, custom-domain support, agent-readable endpoints               |
| Workflows       | structured automation rules, SLA-oriented routing, analytics rollups, CSAT, live customer context cards, GitOps synchronization      |
| Operations      | Docker Compose templates, backup sidecar, first-run setup, doctor CLI, Intercom/Chatwoot importer foundations                        |
| Security        | PostgreSQL row-level security, non-superuser runtime role, AES-256-GCM secret encryption, SSRF allowlisting                          |

<div align="center">
  <img src=".github/assets/widget-preview.png" alt="Subiza customer widget preview" width="49%" />
  <img src=".github/assets/ai-mcp-preview.png" alt="Subiza AI and MCP guardrails preview" width="49%" />
</div>

## Quickstart: self-host with Docker Compose

Requirements: Docker, Docker Compose v2, and a Linux host or local Docker environment.

```bash
git clone https://github.com/jeandedieuh/subiza.git
cd subiza
cp deploy/.env.example deploy/.env
```

Edit `deploy/.env` and set at least:

- `SUBIZA_ENCRYPTION_KEY` — exactly 64 hex characters
- `BETTER_AUTH_SECRET` — at least 32 random characters
- `POSTGRES_PASSWORD`
- `SUBIZA_APP_DB_PASSWORD`

Generate suitable random values on Linux/macOS with `openssl rand -hex 32`. Then start the stack:

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d
```

Open <http://localhost:3000> and complete the first-run setup wizard.

For production, use a pinned image version, HTTPS, SMTP, and the backup profile. The authoritative guide is [`deploy/SELFHOSTING.md`](deploy/SELFHOSTING.md); it covers Dokploy, Coolify, Railway, Fly.io, upgrades, backups, restores, custom help-center domains, troubleshooting, and scale-out.

## Managed cloud

A managed Subiza Cloud deployment is being prepared at `subiza.xyz`. For the `v0.1.0` public beta, the most reliable and fully documented path is self-hosting. Cloud links should be treated as available only after the production deployment is verified live.

## Architecture at a glance

```text
Web widget / agents / channels / API clients
                    │
                    ▼
        subiza-app (Bun + Elysia)
        React platform + widget statics
        realtime + background workers
                    │
                    ▼
        PostgreSQL 19 + pgvector
        RLS · Drizzle · pg-boss · LISTEN/NOTIFY
```

Optional scale-out pieces include Valkey pub/sub, S3-compatible object storage, reverse proxies, and backup sidecars. Read [`docs/architecture.md`](docs/architecture.md) for the current trust boundaries and module layout.

## Documentation

| Document                                         | Purpose                                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------- |
| [`deploy/SELFHOSTING.md`](deploy/SELFHOSTING.md) | authoritative self-hosting, upgrade, backup, restore, and troubleshooting guide |
| [`docs/architecture.md`](docs/architecture.md)   | repository layout, runtime topology, data plane, and trust boundaries           |
| [`docs/roadmap.md`](docs/roadmap.md)             | public beta roadmap and contribution priorities                                 |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)             | development setup, verification commands, PR expectations, and licensing rules  |
| [`SECURITY.md`](SECURITY.md)                     | private vulnerability reporting and supported-version policy                    |
| [`RELEASING.md`](RELEASING.md)                   | maintainer release checklist                                                    |
| [`CHANGELOG.md`](CHANGELOG.md)                   | user-facing release history                                                     |

## CLI and SDK status

The operations CLI is source-available in `apps/cli` but is **not yet published as a supported npm artifact**. Run it from a checkout:

```bash
bun apps/cli/src/index.ts doctor
bun apps/cli/src/index.ts db backup
bun apps/cli/src/index.ts docs push ./docs
bun apps/cli/src/index.ts workflows sync ./workflows --prune
```

The React, React Native, and mobile-agent code in this repository is experimental source, not a supported package release in `v0.1.0`.

The supported `v0.1.0` artifacts are:

- source release
- `ghcr.io/jeandedieuh/subiza`
- `ghcr.io/jeandedieuh/subiza-backup`

## Roadmap

The immediate focus is hardening the public beta: reliable CI, honest documentation, reproducible deployment, backup/restore confidence, and promotion of the k6 benchmark from experimental smoke gate to dependable release evidence. See [`docs/roadmap.md`](docs/roadmap.md).

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md), use GitHub Discussions for questions and ideas, and use Issues for actionable bugs or feature proposals.

Please do not open public issues for vulnerabilities; use the private process in [`SECURITY.md`](SECURITY.md).

## License

Subiza uses an open-core licensing model:

- The core outside the top-level `ee/` directory is licensed under [Apache-2.0](LICENSE).
- Files inside `ee/` are source-available enterprise software under the [Subiza Enterprise Edition License](ee/LICENSE).

See [`NOTICE`](NOTICE) for the boundary summary.
