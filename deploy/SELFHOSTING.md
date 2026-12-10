# Self-hosting Subiza

The authoritative guide to running Subiza on your own infrastructure.
For the **managed-cloud operator** deployment (multi-tenant, billing), see
`deploy/dokploy/CLOUD.md` instead — this document is for single-tenant self-hosting.

---

## 1. What you are deploying

One Docker image — `ghcr.io/jeandedieuh/subiza` — contains everything:

- the API server (Bun + Elysia)
- the platform SPA (agent inbox, settings, first-run wizard)
- the embeddable chat widget statics
- database migrations (applied automatically on boot when `AUTO_MIGRATE=true`)

Alongside it you always need PostgreSQL 19 **with pgvector** (`pgvector/pgvector:pg19` —
migrations run `CREATE EXTENSION vector`, so vanilla Postgres images do not work).
Optionally: a backup sidecar image, and a reverse proxy for TLS.

Published images (multi-arch: `linux/amd64` + `linux/arm64`):

| Image                               | Tags                                                 | Contents                 |
| ----------------------------------- | ---------------------------------------------------- | ------------------------ |
| `ghcr.io/jeandedieuh/subiza`        | `:latest` (stable), `:x.y.z`, `:x.y`, `:edge` (main) | all-in-one app           |
| `ghcr.io/jeandedieuh/subiza-backup` | same tag scheme                                      | pg_dump → S3 backup loop |

Tags are published from git tags (`v0.1.0` → `:0.1.0`, `:0.1`, `:latest`).
**Pin a full version in production** (`SUBIZA_IMAGE=ghcr.io/jeandedieuh/subiza:0.1.0`)
so upgrades are a deliberate act — see [§5 Upgrades](#5-upgrades).

## 2. Prerequisites

- Docker + Docker Compose v2 on any Linux host (1 vCPU / 1 GB RAM minimum; 2 vCPU / 2 GB comfortable)
- A domain pointing at the host if you want TLS (recommended)
- An SMTP provider or Resend key for transactional mail (magic links, invitations) — optional but strongly recommended; without mail, invitation/verification links only appear in server logs
- For backups: any S3-compatible bucket (AWS S3, Cloudflare R2, Backblaze B2, MinIO, Tigris)

## 3. Quickstart (generic Docker Compose)

```bash
git clone https://github.com/jeandedieuh/subiza.git
cd subiza/deploy
cp .env.example .env
```

Edit `deploy/.env` and replace every empty secret. Generate suitable random values with:

```bash
openssl rand -hex 32   # use once for SUBIZA_ENCRYPTION_KEY, again for BETTER_AUTH_SECRET,
                       # and again for each database password
```

The minimum production values are:

```env
SUBIZA_ENCRYPTION_KEY=<64 hex chars>
BETTER_AUTH_SECRET=<long random string>
POSTGRES_PASSWORD=<random>
SUBIZA_APP_DB_PASSWORD=<random-different>
APP_URL=https://support.example.com
PLATFORM_URL=https://support.example.com
MAIL_FROM=support@example.com
SMTP_HOST=smtp.example.com
SMTP_USER=...
SMTP_PASSWORD=...
```

Then:

```bash
docker compose up -d          # add --profile tls for the Caddy HTTPS proxy
docker compose logs -f subiza-app
```

When running from the repository root instead of `deploy/`, make the env file explicit:

```bash
docker compose --env-file deploy/.env -f deploy/docker-compose.yml up -d
```

Open `APP_URL` — the **first-run wizard** creates your admin account and workspace.
No manual seeding or CLI bootstrapping is needed.

Compose files per platform:

| Platform        | File                                | Notes                                                                                    |
| --------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Generic Compose | `deploy/docker-compose.yml`         | optional `tls` profile (Caddy), `backup` profile                                         |
| Dokploy         | `deploy/dokploy/docker-compose.yml` | paste into a Dokploy Compose service; Dokploy terminates TLS — no proxy service included |
| Coolify         | `deploy/coolify/docker-compose.yml` | import as a Coolify compose service                                                      |
| Railway         | `deploy/railway/railway.json`       | builds the root Dockerfile directly                                                      |
| Fly.io          | `deploy/fly/fly.toml`               | needs external Postgres 19 + S3 (see file comments)                                      |

### Custom help-center domains (optional)

If your customers point `help.theircompany.com` at your server, use the `tls` profile:
the bundled `deploy/Caddyfile` terminates TLS on-demand for arbitrary domains and asks
the app whether each domain is a registered help center before issuing a certificate.
Point customer DNS at your host and register the domain in workspace settings.

## 4. Environment reference

`apps/server/.env.example` is the full source of truth. The required minimum:

| Variable                                      | Why                                                                                                                              |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `SUBIZA_ENCRYPTION_KEY`                       | 64 hex chars — encrypts channel credentials at rest. **Losing it makes stored credentials unrecoverable.**                       |
| `BETTER_AUTH_SECRET`                          | session/token signing secret                                                                                                     |
| `POSTGRES_PASSWORD`, `SUBIZA_APP_DB_PASSWORD` | superuser (migrations/backups) and non-superuser RLS runtime role                                                                |
| `APP_URL` / `PLATFORM_URL`                    | public origin — drives CORS, OAuth callbacks, cookie scope                                                                       |
| `MAIL_FROM`                                   | **bare email only** (`support@example.com`) — display-name format (`Name <x@y>`) fails validation and the server refuses to boot |

Common traps verified in smoke testing:

- `MAIL_FROM` with a display name → boot crash (`Invalid email`)
- Database without pgvector → migration `0001` fails (`CREATE EXTENSION vector`)
- Running the app DB user as superuser → RLS is bypassed; the templates create the
  `subiza_app` role with `NOBYPASSRLS` via `postgres/init-roles.sh` — keep that mount
- Empty optional env values are safe (treated as unset), but OAuth client ID/secret
  pairs must be set together or not at all

## 5. Upgrades

Upgrading runs database migrations automatically (`AUTO_MIGRATE=true`) and migrations
are **forward-only** — take a backup first.

```bash
cd deploy
# 1. snapshot (if the backup profile is running you already have nightly dumps;
#    force a fresh one:)
docker compose --profile backup exec backup sh /usr/local/bin/pg-dump-s3.sh

# 2. pull the new image and recreate
docker compose pull
docker compose up -d

# 3. verify
curl -fsS http://localhost:3000/health/ready
docker compose logs --tail 50 subiza-app
```

Rollback caveat: you can always roll back to the previous image tag, but if the new
version already ran migrations, the old image may not understand the new schema.
Restore the pre-upgrade database snapshot when rolling back across a migration boundary.
`SUBIZA_ENCRYPTION_KEYS_PREVIOUS` exists for key rotation, not downgrade protection.

No auto-update machinery (watchtower etc.) is included on purpose: unattended upgrades
plus irreversible migrations plus no guaranteed fresh backup is how instances die.

## 6. Backups

The backup sidecar runs `pg_dump` on boot (so every deploy leaves a pre-migration
snapshot) and then every `BACKUP_INTERVAL_SECONDS` (default 86400 = nightly),
uploads gzip-compressed custom-format dumps to S3, and prunes objects older than
`RETENTION_DAYS` (default 30).

Enable it (generic compose / dokploy template):

```env
BACKUP_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com   # empty for AWS S3
BACKUP_S3_BUCKET=subiza-backups
BACKUP_S3_ACCESS_KEY=...
BACKUP_S3_SECRET_KEY=...
```

```bash
docker compose --profile backup up -d
docker compose logs backup    # expect: "[...] starting backup" then upload success
```

### Restore procedure

```bash
# 1. fetch + decompress the dump
aws s3 cp s3://subiza-backups/subiza/subiza-<timestamp>.dump.gz . --endpoint-url <endpoint>
gunzip subiza-<timestamp>.dump.gz

# 2. restore into a fresh database (the app must be stopped)
docker compose stop subiza-app
cat subiza-<timestamp>.dump | docker compose exec -T subiza-db \
  pg_restore -U subiza -d subiza --clean --if-exists --no-owner
docker compose start subiza-app
```

Test restores periodically — an untested backup is a rumor.

## 7. Verification & troubleshooting

```bash
bun apps/cli/src/index.ts doctor   # config/env diagnosis from a source checkout
curl localhost:3000/health/live    # process up
curl localhost:3000/health/ready   # db + pubsub wired
```

| Symptom                                                       | Likely cause                                                                                                                                                                                                               |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| container exits immediately                                   | schema-invalid env — read `docker compose logs subiza-app`; MAIL_FROM display-name format is the classic                                                                                                                   |
| `/health/ready` never goes green                              | database unreachable or pgvector missing                                                                                                                                                                                   |
| deep links (refresh on `/inbox/...`) 404                      | you are fronting the app with a proxy that strips paths — the SPA fallback is built into the image since v0.1.0                                                                                                            |
| magic links never arrive                                      | SMTP not configured or wrong credentials; check logs for the mail driver warning                                                                                                                                           |
| browsing by IP/unknown hostname shows `Help center not found` | expected: any Host outside `APP_URL`/`PLATFORM_URL`/`ADMIN_URL` is treated as a customer help-center custom domain. Access the app through the exact configured origin, or set `APP_URL` to the origin you actually browse |
| uploads fail after restart                                    | `subiza_uploads` volume not mounted / `STORAGE_DRIVER` mismatch                                                                                                                                                            |

## 8. Scaling notes

The default single-node shape (`SUBIZA_ROLE=all`, `PUBSUB_DRIVER=postgres`,
`STORAGE_DRIVER=local`) carries you a long way — the benchmark target is 10k idle
websocket connections on 2 vCPU. Beyond that, `deploy/docker-compose.scale.yml`
shows the split: web/worker roles, Valkey fan-out (`PUBSUB_DRIVER=valkey`), and
mandatory S3 storage (`STORAGE_DRIVER=s3`) since uploads must be shared across replicas.
Scale-out is a migration, not a toggle: move existing uploads to the bucket first.
