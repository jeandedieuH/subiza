# Subiza Cloud — Dokploy deployment runbook

This is the runbook for the **managed cloud** deployment (`SUBIZA_DEPLOYMENT_MODE=cloud`):
marketing + platform/API + admin on one Dokploy host. For the self-hoster template see
`docker-compose.yml` in this directory — the two are intentionally separate.

## Architecture

One Dokploy Compose project (`docker-compose.cloud.yml`), five services:

| Service      | Image / build              | Public domain                  | Purpose                                                                      |
| ------------ | -------------------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| `subiza-db`  | `pgvector/pgvector:pg19`   | — internal only                | Postgres 19 + pgvector, RLS roles                                            |
| `subiza-app` | root `Dockerfile`          | `app.subiza.xyz`               | API + auth + platform SPA + widget + workers (single-node `SUBIZA_ROLE=all`) |
| `marketing`  | `Dockerfile.marketing`     | `subiza.xyz`, `www.subiza.xyz` | prerendered static site behind nginx                                         |
| `admin`      | `Dockerfile.admin`         | `admin.subiza.xyz`             | operator dashboard SPA behind nginx                                          |
| `backup`     | `deploy/backup/Dockerfile` | —                              | pg_dump → gzip → R2 on start, then every 24h, 30-day retention               |

Key facts that shaped this design:

- The platform SPA and widget are compiled **into** the server image — `app.subiza.xyz` is one container serving API + app + widget.
- Marketing has no server functions or API routes and every page is prerendered, so it is served as pure static files. If server functions are ever added to `apps/marketing`, its image must switch to running `dist/server/server.js` under Bun.
- Admin is a pure SPA calling the API cross-origin; the server already whitelists `ADMIN_URL` in CORS + Better Auth trusted origins.
- `/ee` (billing/SSO/custom roles) ships as TypeScript source in the server image and is imported at runtime when `SUBIZA_LICENSE_KEY` is present (any non-empty string — the mechanism is presence-based).
- Uploads live in S3 (R2), not in a volume — so there is no uploads volume to back up; the database is the only stateful data.

## Cockpit checklist (in order)

### 1. DNS

Point these at the Dokploy server's IP. If using Cloudflare, set records to
**DNS only** (grey cloud) — proxying is unnecessary and complicates Traefik's TLS issuance:

- `subiza.xyz` — A record
- `www.subiza.xyz` — CNAME → `subiza.xyz` (or A record)
- `app.subiza.xyz` — A record
- `admin.subiza.xyz` — A record

### 2. Cloudflare R2

1. Create buckets `subiza-uploads` and `subiza-backups`.
2. Create one R2 API token with Object Read & Write access to **both** buckets.
3. Record: account endpoint (`https://<account-id>.r2.cloudflarestorage.com`), access key, secret.

### 3. Emailit

Grab the API key for the verified `prestigetech.dev` domain. Transactional mail in cloud
mode always goes through Emailit regardless of `MAIL_DRIVER` (that setting is self-host only).
Whenever you later verify `subiza.xyz` in Emailit, switching sender is a one-line env change
(`MAIL_FROM=hello@subiza.xyz`).

### 4. Google Cloud (sign-in + Gmail mailbox OAuth)

One project covers both:

1. Create a project, configure the OAuth consent screen (external).
2. Enable the **Gmail API**.
3. Create one OAuth 2.0 web client. Authorized redirect URIs:
   - `https://app.subiza.xyz/api/auth/callback/google` (sign-in)
   - `https://app.subiza.xyz/api/v1/channels/email/oauth/gmail/callback` (mailbox connect)
4. The same client ID/secret can serve both `GOOGLE_CLIENT_*` and `GMAIL_CLIENT_*` —
   or use separate clients if you prefer independent rotation.

### 5. Dokploy

1. **Create project** → **Compose** service → source: git repo `jeandedieuH/subiza`, branch `main`,
   compose path `deploy/dokploy/docker-compose.cloud.yml`.
2. **Environment tab**: paste everything from `deploy/dokploy/.env.cloud.local`
   (generated locally, gitignored — fill in the cockpit values first).
3. **Domains tab** — create four entries (certificate: Let's Encrypt):
   | Host               | Service    | Container port |
   | ------------------ | ---------- | -------------- |
   | `subiza.xyz`       | marketing  | 80             |
   | `www.subiza.xyz`   | marketing  | 80             |
   | `app.subiza.xyz`   | subiza-app | 3000           |
   | `admin.subiza.xyz` | admin      | 80             |
4. Deploy. First build takes several minutes (full monorepo install + three independent builds).
5. **Auto-deploy**: enable the webhook for pushes to `main` in the service settings.

### 6. First-run verification

1. `https://app.subiza.xyz/health/live` → 200.
2. `https://subiza.xyz` loads; pricing/features render; no docs links anywhere.
3. Sign up at `https://app.subiza.xyz/signup` with the allowlisted email →
   magic-link/verification mail arrives via Emailit (check the Emailit dashboard log if not).
4. `https://admin.subiza.xyz` → sign in with the same email → super-admin access.
5. Widget: `curl https://app.subiza.xyz/widget/loader.js` — the embed loader should be served.
6. Backup: `docker logs` on the backup container should show a completed snapshot
   shortly after start; confirm the object appears in the `subiza-backups` R2 bucket.

## Environment reference

Generated secrets live in `deploy/dokploy/.env.cloud.local` (gitignored). Regenerate any of
them with `openssl rand -hex 32` — but note rotating `SUBIZA_ENCRYPTION_KEY` requires
key-ring migration (`SUBIZA_ENCRYPTION_KEYS_PREVIOUS`), and rotating database passwords
requires coordinating both users in Postgres.

| Variable                                          | Required | Notes                                                                                                                      |
| ------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                               | yes      | superuser password, used by migrations + backup                                                                            |
| `SUBIZA_APP_DB_PASSWORD`                          | yes      | RLS-enforced runtime role password                                                                                         |
| `SUBIZA_ENCRYPTION_KEY`                           | yes      | 64 hex chars — encrypts channel secrets at rest                                                                            |
| `BETTER_AUTH_SECRET`                              | yes      | session signing                                                                                                            |
| `SUBIZA_LICENSE_KEY`                              | yes      | any long random string activates `/ee`                                                                                     |
| `ADMIN_ALLOWLIST_EMAILS`                          | yes      | comma-separated; these accounts become super-admins                                                                        |
| `S3_ENDPOINT` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` | yes      | R2 credentials shared by uploads + backups                                                                                 |
| `EMAILIT_API_KEY`                                 | yes      | without it no signup/verification mail can send                                                                            |
| `MAIL_FROM`                                       | yes      | default `hello@prestigetech.dev` (bare email — the env schema validates with `z.email()`, display-name format is rejected) |
| `GOOGLE_CLIENT_ID/SECRET`                         | optional | sign-in with Google — both or neither                                                                                      |
| `GMAIL_CLIENT_ID/SECRET`                          | optional | Gmail mailbox OAuth — both or neither                                                                                      |
| `POLAR_*`                                         | optional | fill when activating card billing — see below                                                                              |
| `FLUTTERWAVE_*`                                   | optional | mobile-money billing                                                                                                       |
| `VAPID_*`                                         | optional | web push notifications to agents                                                                                           |
| `AI_GATEWAY_API_KEY`                              | optional | bootstrap fallback; prefer configuring AI in the admin UI                                                                  |

## Activating payments later

Free tier is the launch state; workspaces without a subscription row get
`CLOUD_PLAN_CATALOG.free` limits. To activate:

1. Polar: create products for Starter/Growth/Scale × monthly/annual + credit packs (500/1000/2500),
   an access token, and a webhook pointing at `https://app.subiza.xyz/api/v1/ee/billing/webhook/polar`.
2. Fill the `POLAR_*` values in Dokploy's Environment tab, redeploy. No compose edits needed —
   the vars are already wired with `${VAR:-}` expansion.
3. Flutterwave: same with `FLUTTERWAVE_SECRET_KEY`; fulfillment is server-side verification,
   there is intentionally no webhook secret.

## Backup & restore

- Nightly snapshots at container start + every 24h, gzip-compressed custom-format dumps in
  `s3://subiza-backups/subiza/`, pruned after `BACKUP_RETENTION_DAYS` (30).
- Restore: download + gunzip the dump, then `pg_restore` against a fresh database
  (or use the source-checkout CLI: `bun apps/cli/src/index.ts db restore --file <dump> --yes`).
  Test this once before you need it.

## Custom Help Center Domains (on-demand TLS)

Customer Help Center custom domains (Growth, Scale, Enterprise) use the `help-center-proxy`
Caddy sidecar included in `deploy/dokploy/docker-compose.cloud.yml` under the `custom-domains`
profile (`deploy/Caddyfile.cloud`). It queries
`http://subiza-app:3000/api/v1/internal/help-center-domain/ask` before issuing Let's Encrypt
certificates, verifying the hostname belongs to a workspace entitled to `customHelpCenterDomain`.

To enable on a dedicated IP or ingress VM without colliding with Dokploy's Traefik:

1. Run `docker compose -f deploy/dokploy/docker-compose.cloud.yml --profile custom-domains up -d help-center-proxy` (setting `HELP_CENTER_HTTP_PORT=80` and `HELP_CENTER_HTTPS_PORT=443` on the dedicated ingress host).
2. Instruct customers to point a CNAME for `help.customer.com` at that ingress hostname (or add `subiza-verify=<workspaceId>` TXT), then click **Verify DNS** in Knowledge Base → Portals.

## Other post-launch notes

- **Docs links** — hidden in marketing (nav, footer, developer spotlight) until real docs
  exist; search for the NOTE in `apps/marketing/src/content/navigation.ts` to re-add.
- **Scale-out** — `deploy/docker-compose.scale.yml` documents the web/worker split with
  Valkey fan-out when one node stops being enough.
- **Web push (VAPID)** — generate keys (`bunx web-push generate-vapid-keys`), fill both
  vars + `VAPID_SUBJECT`, redeploy.
