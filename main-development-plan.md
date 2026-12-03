# Subiza — Master Development Plan

**Project Name:** Subiza _(Kinyarwanda: "answer" / "reply")_  
**Vision:** A high-performance, ultra-lightweight, AI-native, and self-hostable customer support platform engineered for modern product, engineering, and support teams.  
**Core Thesis:** Deliver Linear-grade inbox speed, a sub-15 KB Shadow DOM embeddable widget, zero-markup BYOK + MCP agentic AI, and a two-container (`< 350 MB` idle RAM) self-hosted footprint that scales cleanly from a \$5–\$10 VPS to multi-tenant Managed Cloud without rewrites.

---

## 1. Executive Summary, Engineering Budgets & ADR Index

### 1.1 Product Positioning & Dual-Track Strategy

Subiza follows a **Dual-Track** strategy:

1. **Universal Core + B2B SaaS Engineering Polish First:** Ship an ultra-fast keyboard-first Agent Inbox, `< 15 KB` Web Widget, Bi-Directional Email, Bun-native SSR Help Center, Hybrid RAG + BYOK AI + MCP Tool Runner, Live Customer Cards, Structured Workflows/SLAs, API-First OpenAPI/Standard Webhooks, and first-party engineering connectors (Slack Connect, Discord, GitHub Issues, Linear).
2. **Modular Channel & Mobile Packs:** Layer B2C messaging (Meta WhatsApp Cloud API, proactive campaign triggers) and mobile SDKs (`@subiza/react-native` for Expo) onto the same channel-agnostic timeline without bloating the core.

### 1.2 Non-Negotiable Engineering & Performance Budgets

| Pillar                    | Concrete Target                                                       | Verification Method                 |
| :------------------------ | :-------------------------------------------------------------------- | :---------------------------------- |
| **Web Widget Weight**     | `< 15 KB` gzipped total (`loader.js < 3 KB` + lazy `chat.js < 12 KB`) | CI bundle-size gate on every PR     |
| **Self-Hosted Footprint** | `< 350 MB` idle RAM across 2 containers (`subiza-app` + `pgvector`)   | CI Docker memory assertion          |
| **API & Inbox Latency**   | `< 50 ms` p95 API/message ingestion; `0 ms` perceived UI triage lag   | `k6` load benchmark + optimistic UI |
| **Hybrid RAG Retrieval**  | `< 20 ms` p95 Postgres HNSW (`halfvec`) + `tsvector` RRF query        | Ephemeral Postgres benchmark suite  |
| **Help Center TTFB**      | `< 15 ms` cached SSR response (`ETag` + LRU compiled Markdown)        | Integration HTTP timing test        |
| **Concurrency Target**    | `10,000` idle WebSockets + `200 msg/s` on 2 vCPU / 2 GB RAM VPS       | Pre-release `k6` soak test          |
| **AI Cost Transparency**  | `\$0` platform markup (100% BYOK); raw token telemetry per turn       | `ai_trace` ledger audit             |
| **Time to Self-Host**     | `< 3 minutes` via single `docker-compose.yml` (`AUTO_MIGRATE=true`)   | Clean VM smoke test                 |

### 1.3 Architectural Decision Record (ADR) Index

| ADR         | Decision                                                                                             | Rationale                                                                                                                                    |
| :---------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| **ADR-001** | **Single Bun Container (`ElysiaJS` + Vite React SPA + Bun React SSR Help Center)**                   | Keeps idle RAM `< 350 MB` (2 containers total). Inbox is a real-time SPA; Help Center gets fast SSR without a separate Next.js/Node runtime. |
| **ADR-002** | **Better Auth (`drizzleAdapter` + Elysia mount)**                                                    | Eliminates hand-rolling Argon2id, MFA/TOTP, Magic Links, Org/RBAC, API Keys, and `/ee` OIDC/SAML + SCIM.                                     |
| **ADR-003** | **PostgreSQL 17+ Unified Data Plane (`pgvector` `halfvec`, `tsvector`, `pg-boss`, `LISTEN/NOTIFY`)** | Zero Redis/Elasticsearch/ClickHouse required for single-node self-hosting; cleanly scales out via `PUBSUB_DRIVER=valkey`.                    |
| **ADR-004** | **Defense-in-Depth Multi-Tenancy (RLS + `withWorkspace()` + `UUIDv7` + AES-256-GCM)**                | Non-superuser DB role with transaction-scoped `SET LOCAL app.workspace_id` turns tenant isolation into a DB invariant.                       |
| **ADR-005** | **Dimension-Agnostic `kb_chunk_embeddings` with `halfvec` HNSW**                                     | Prevents BYOK model lock-in (supports 768d, 1536d, 3072d models simultaneously) and cuts vector RAM by 50%.                                  |
| **ADR-006** | **Vercel AI SDK + Official MCP TS SDK**                                                              | Standardized BYOK multi-provider streaming, Zod structured outputs, token accounting, and Streamable HTTP/SSE MCP execution.                 |
| **ADR-007** | **Two-Stage Preact + Shadow DOM Widget (`adoptedStyleSheets`)**                                      | Guarantees `< 15 KB` gzipped payload and strict host CSS/CSP isolation (zero `eval` or `unsafe-inline`).                                     |
| **ADR-008** | **TanStack Query + Zustand + Typed Elysia WebSocket Delta Stream**                                   | Delivers `0 ms` optimistic inbox UX with `last_event_id` gap-fill catch-up and zero extra sync containers.                                   |
| **ADR-009** | **Adapter-First Email (Webhooks/API + SMTP + IMAP Polling)**                                         | Supports zero-maintenance webhooks (Resend/Postmark/SES/Emailit/Cloudflare) and zero-third-party self-hosted IMAP/SMTP.                      |
| **ADR-010** | **Structured Rule & Pipeline Engine + YAML GitOps (No Freeform Node Canvas)**                        | Easier to debug, version-control (`subiza sync`), and test than visual node spaghetti while AI + MCP handles dynamic dialogs.                |
| **ADR-011** | **Split-Personality UI System (Precision Inbox + Brandable Customer Surfaces)**                      | Agents get Linear/Plain speed (`Tailwind v4 + Shadcn + Tiptap + cmdk`); end users get warm, brandable, RTL-ready surfaces.                   |
| **ADR-012** | **Apache-2.0 Generous Core + Isolated `/ee` Commercial Module**                                      | Maximizes developer trust and adoption; monetizes enterprise governance (SAML/SCIM, custom RBAC, SIEM audit, white-label, Cloud).            |

---

## 2. System Architecture, Monorepo Layout & Deployment Topology

### 2.1 Technology Stack Matrix

| Layer                    | Choice                           | Key Libraries / Details                                                                              |
| :----------------------- | :------------------------------- | :--------------------------------------------------------------------------------------------------- |
| **Runtime & HTTP/WS**    | Bun + ElysiaJS v2 + TypeScript   | `elysia@2.0.0-rc.*`, `@elysia/*` plugins, `elysia/websocket`, Standard Schema (`Zod`), `Eden Treaty` |
| **Agent Inbox Frontend** | React 19 + Vite + TypeScript     | Tailwind CSS v4, Shadcn UI (Radix), TanStack Router, TanStack Query, Zustand, Tiptap, `cmdk`         |
| **Help Center**          | Bun-Native React SSR             | `react-dom/server`, Shiki + Remark/Rehype LRU cache, `llms.txt` & `.md` routes                       |
| **Web Widget**           | Preact + Vanilla TS + Shadow DOM | Constructable Stylesheets (`adoptedStyleSheets`), two-stage lazy bundle (`< 15 KB` gzip)             |
| **Mobile SDK**           | React Native (Expo)              | `@subiza/react-native` (TypeScript, Expo push hooks, Uniwind styling compatibility)                  |
| **Database & Search**    | PostgreSQL 17+ (`pgvector`)      | Drizzle ORM, `halfvec` HNSW, `tsvector` + `pg_trgm`, `pg-boss`, `LISTEN/NOTIFY`                      |
| **Authentication**       | Better Auth                      | Drizzle Postgres adapter, Argon2id, TOTP MFA, Organizations, API Keys, `/ee` SAML/SCIM               |
| **AI & MCP**             | Vercel AI SDK + MCP SDK          | `ai`, OpenAI/Anthropic/Gemini/OpenRouter/Ollama adapters, `@modelcontextprotocol/sdk`                |
| **Storage & PubSub**     | Pluggable Drivers                | Local Disk (default) / S3-compatible (R2/S3/MinIO); Postgres `LISTEN/NOTIFY` / Valkey                |
| **Observability & CI**   | Pino + Prometheus + OTel + Biome | Structured JSON logs, `/metrics`, optional OTLP, `bun test`, Playwright, `k6`                        |

### 2.2 Monorepo Structure (Bun Workspaces + Turborepo)

```text
subiza/
├── apps/
│   ├── server/                   # ElysiaJS API (modules/<feature>/{index,service,model}, libs/, plugins/), WS, SSR, pg-boss
│   ├── platform/                 # Vite + React Agent Inbox SPA (routes, components/*, stores/, hooks/)
│   ├── widget/                   # <15 KB Shadow DOM Preact/TS launcher (loader.ts) + lazy chat bundle (chat.tsx)
│   └── cli/                      # @subiza/cli (local dev, DB backup/restore, docs & YAML workflow GitOps sync)
├── packages/
│   ├── db/                       # Drizzle schema, SQL migrations, RLS policies, withWorkspace() helper, RRF SQL
│   ├── shared/                   # Zod schemas (single source of truth), typed IDs (UUIDv7), Standard Webhooks types
│   ├── auth/                     # Better Auth config, Elysia RBAC guards, AES-256-GCM envelope crypto, SSRF guard
│   ├── ai/                       # Vercel AI SDK provider registry, RRF retriever, PII redactor, MCP client & policy engine
│   ├── channels/                 # Email (Webhook/SMTP/IMAP), Slack Connect, Discord, WhatsApp Cloud API, GitHub/Linear
│   ├── workflows/                # Zod-validated JSON/YAML rule & SLA DAG evaluator, business hours, macro runner
│   ├── sdk-react/                # @subiza/react thin typed widget wrapper
│   └── sdk-mobile/               # @subiza/react-native (Expo-compatible SDK + push registration)
├── ee/                           # Optional Commercial Enterprise module (SAML/OIDC, SCIM, custom RBAC, SIEM, Cloud billing)
├── deploy/
│   ├── docker-compose.yml        # Default 2-container production stack (subiza-app + pgvector:pg17)
│   ├── docker-compose.scale.yml  # Multi-node reference stack (API + Worker + Valkey + Caddy/S3)
│   ├── Caddyfile                 # Reference reverse proxy with automatic custom-domain TLS
│   ├── coolify/                  # 1-click Coolify template
│   ├── dokploy/                  # 1-click Dokploy template
│   ├── railway/                  # Railway template
│   └── fly/                      # Fly.io template
├── tests/
│   ├── e2e/                      # Playwright (Shadow DOM embed, chat <-> inbox roundtrip, AI/MCP approval)
│   └── load/                     # k6 scripts (10k idle WS + 200 msg/s soak tests)
├── biome.json
├── tsconfig.base.json
├── turbo.json                    # Workspace task graph, cache inputs/outputs, and design-token codegen orchestration
└── package.json
```

### 2.3 Deployment Topologies

#### Default Single-Node Self-Hosted (2 Containers, `< 350 MB` Idle RAM)

```text
             ┌────────────────────────────────────────────────────┐
             │  Clients: Widget, Email, Slack, Discord, Agent UI  │
             └─────────────────────────┬──────────────────────────┘
                                       │ HTTPS / WSS / Webhooks
             ┌─────────────────────────▼──────────────────────────┐
             │  Caddy (Optional Host TLS) -> subiza-app (Bun)     │
             │  • ElysiaJS REST + OpenAPI + uWebSockets Hub       │
             │  • Static Vite SPA Inbox (/app/*)                  │
             │  • Bun React SSR Help Center (/help/* + customHost)│
             │  • AI/MCP Engine + In-Process pg-boss Worker       │
             │  • Local Volume (/data/uploads)                    │
             └─────────────────────────┬──────────────────────────┘
                                       │ TCP / Unix Socket
             ┌─────────────────────────▼──────────────────────────┐
             │  subiza-db (pgvector/pgvector:pg17)                │
             │  • Multi-Tenant Tables + Non-Superuser RLS Role    │
             │  • halfvec HNSW + tsvector + pg_trgm Indexes       │
             │  • pg-boss Queues + LISTEN/NOTIFY                  │
             └────────────────────────────────────────────────────┘
```

#### Horizontal Scale-Out Topology (Env-Var Configured, Zero Code Changes)

Activated by setting:

- `SUBIZA_ROLE=api,ws` on stateless web/socket nodes behind a sticky/WS-aware load balancer
- `SUBIZA_ROLE=worker` on background worker replicas (AI ingestion, embeddings, email IMAP/outbound, workflows, webhooks, analytics rollups)
- `PUBSUB_DRIVER=valkey` (`VALKEY_URL=...`) for cross-node WebSocket delta fanout and presence heartbeats
- `STORAGE_DRIVER=s3` (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`) for R2/S3/MinIO attachments

---

## 3. Database & Multi-Tenant Data Architecture (PostgreSQL 17+)

### 3.1 Core Data Invariants

1. **Universal `workspace_id` Scoping:** Every tenant-owned table includes `workspace_id UUID NOT NULL` as the leading column in its composite indexes `(workspace_id, ...)`.
2. **PostgreSQL Row-Level Security (RLS):**
   - Migrations run under a privileged migration role; the application runtime connects as a **non-superuser** role (`subiza_app`) that does **not** have `BYPASSRLS`.
   - Every tenant request/job executes inside `withWorkspace(workspaceId, fn)`, which opens a Drizzle transaction and sets `SELECT set_config('app.workspace_id', $1, true)` (`SET LOCAL`, transaction-scoped—safe with PgBouncer transaction pooling).
   - RLS policy on every tenant table:

     ```sql
     ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
     ALTER TABLE conversations FORCE ROW LEVEL SECURITY;
     CREATE POLICY workspace_isolation ON conversations
       USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
       WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
     ```

3. **Time-Ordered Primary Keys (`UUIDv7`) + Typed Public IDs:**
   - Internal PKs use `Bun.randomUUIDv7()` stored natively as Postgres `uuid` for sequential B-tree inserts and zero page fragmentation.
   - API/UI surfaces map IDs with deterministic prefixes (`ws_`, `usr_`, `cnt_`, `conv_`, `evt_`, `col_`, `art_`, `wf_`, `mcp_`, `wh_`, `card_`, `key_`) for instant debuggability.
4. **Advisory-Locked Startup Migrations:** When `AUTO_MIGRATE=true`, boot acquires `pg_advisory_lock` before running Drizzle migrations so multi-replica rolling deploys never race.

### 3.2 Complete Schema Domains

#### Domain 1 — Tenancy, Auth & Access (Better Auth + Workspace Extensions)

- `users` (`id`, `email`, `email_verified`, `password_hash`, `name`, `avatar_url`, `two_factor_enabled`, `created_at`)
- `sessions`, `accounts`, `verifications`, `two_factors` (managed by Better Auth Drizzle adapter)
- `workspaces` (`id`, `slug`, `name`, `custom_domain`, `plan_tier`, `settings_json`, `ai_config_encrypted`, `hmac_secret_encrypted`, `retention_days`, `created_at`)
- `workspace_members` (`id`, `workspace_id`, `user_id`, `role` [`owner`, `admin`, `agent`, `viewer`], `custom_role_id` [nullable `/ee`], `presence_status` [`online`, `away`, `offline`], `max_concurrent_chats`, `created_at`)
- `teams` & `team_members` (`id`, `workspace_id`, `name`, `routing_mode` [`manual`, `round_robin`, `load_balanced`], `business_hours_json`)
- `api_keys` (`id`, `workspace_id`, `name`, `key_prefix`, `key_hash`, `scopes_json`, `last_used_at`, `expires_at`)

#### Domain 2 — Channel-Agnostic Contacts & Identity Resolution

- `contacts` (`id`, `workspace_id`, `name`, `primary_email`, `phone`, `locale`, `timezone`, `attributes_json`, `merged_into_contact_id`, `anonymized_at`, `first_seen_at`, `last_seen_at`)
- `contact_identities` (`id`, `workspace_id`, `contact_id`, `provider` [`external_id`, `email`, `whatsapp`, `slack`, `discord`, `anonymous_token`], `identifier`, `verified_at`, `meta_json`) — `UNIQUE(workspace_id, provider, identifier)`
- **Transactional Anonymous-to-Authenticated Merge:**
  When an anonymous widget visitor authenticates with HMAC-verified `external_id`:
  1. Lock both anonymous and target `contacts` rows (`SELECT ... FOR UPDATE` in deterministic UUID order to prevent deadlocks).
  2. Re-point `conversations.contact_id`, `contact_identities.contact_id`, and `csat_ratings.contact_id` to the canonical contact.
  3. Merge non-conflicting `attributes_json` keys and set `merged_into_contact_id` on the deprecated anonymous contact.
  4. Emit a `system` audit `timeline_events` entry inside the same SQL transaction.

#### Domain 3 — Append-Only Conversation Timeline & CSAT

- `conversations` (`id`, `workspace_id`, `contact_id`, `channel` [`widget`, `email`, `slack`, `discord`, `whatsapp`, `mobile`, `api`], `status` [`open`, `snoozed`, `pending_ai`, `resolved`], `priority` [`urgent`, `high`, `normal`, `low`], `assignee_id`, `team_id`, `subject`, `tags_text[]`, `snoozed_until`, `sla_policy_id`, `first_response_due_at`, `resolution_due_at`, `first_responded_at`, `resolved_at`, `last_event_id`, `last_event_at`, `metadata_json`)
- `timeline_events` (`id`, `workspace_id`, `conversation_id`, `seq_num` [monotonically increasing per workspace for WS catch-up], `actor_type` [`contact`, `agent`, `ai_agent`, `system`], `actor_id`, `event_type` [`message`, `internal_note`, `status_change`, `assignment`, `ai_trace`, `tool_approval_request`, `tool_approval_resolution`, `sla_warning`, `sla_breach`, `issue_link`], `visibility` [`public`, `internal`], `body_markdown`, `body_html_sanitized`, `attachments_json`, `channel_meta_json`, `created_at`)
- `email_thread_refs` (`id`, `workspace_id`, `conversation_id`, `message_id_header`, `in_reply_to`, `references_headers`, `subject_normalized`) — indexed on `(workspace_id, message_id_header)` for O(1) RFC 5322 threading.
- `csat_ratings` (`id`, `workspace_id`, `conversation_id`, `contact_id`, `score` [1..5], `comment`, `channel`, `submitted_at`)

#### Domain 4 — Knowledge Base & Dimension-Agnostic Hybrid RAG

- `kb_sources` (`id`, `workspace_id`, `type` [`native_kb`, `github`, `pdf_upload`, `url_crawler`], `name`, `config_encrypted`, `sync_status`, `last_synced_at`)
- `kb_collections` (`id`, `workspace_id`, `parent_id`, `slug`, `title`, `description`, `visibility` [`public`, `private`], `locale`, `sort_order`)
- `kb_articles` (`id`, `workspace_id`, `collection_id`, `source_id`, `slug`, `title`, `content_markdown`, `compiled_html_cache`, `content_hash`, `status` [`draft`, `published`], `locale`, `git_source_path`, `published_at`, `updated_at`)
- `kb_chunks` (`id`, `workspace_id`, `article_id`, `chunk_index`, `heading_path`, `content_text`, `token_count`, `search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(heading_path, '') || ' ' || content_text)) STORED`) — GIN index on `search_tsv` + GIN `gin_trgm_ops` index on `content_text`.
- `kb_chunk_embeddings` (`id`, `workspace_id`, `chunk_id`, `model_id`, `dimensions`, `embedding halfvec`, `is_active`, `created_at`):
  - **Zero BYOK Lock-In:** Decoupling vectors from `kb_chunks` allows multiple `(model_id, dimensions)` sets to coexist during model migrations.
  - **Partial Expression HNSW Indexes:** Create per-dimension partial HNSW indexes (`USING hnsw ((embedding::halfvec(1536)) halfvec_cosine_ops) WHERE is_active = true AND dimensions = 1536`, plus `768`, `1024`, `3072`). Using `halfvec` supports up to 4,000 dimensions (unlike `vector`'s 2,000-dim HNSW cap) and halves memory usage.
  - Switching embedding models triggers a `pg-boss` re-indexing batch that builds the new vectors with `is_active = false`, atomically flips `is_active` inside a transaction once 100% complete, and deletes stale rows.

#### Domain 5 — AI, MCP & Live Customer Cards

- `ai_agents` (`id`, `workspace_id`, `name`, `autonomy_mode` [`off`, `copilot_only`, `autonomous`], `router_model`, `agent_model`, `copilot_model`, `confidence_threshold`, `system_prompt`, `pii_redaction_enabled`, `topic_rules_json`)
- `ai_usage_ledger` (`id`, `workspace_id`, `conversation_id`, `timeline_event_id`, `provider`, `model`, `tier`, `input_tokens`, `output_tokens`, `cached_tokens`, `estimated_cost_usd`, `latency_ms`, `created_at`)
- `mcp_servers` (`id`, `workspace_id`, `name`, `transport` [`streamable_http`, `http_sse`], `endpoint_url`, `auth_headers_encrypted`, `tool_policies_json`, `arg_guardrails_json`, `health_status`, `last_synced_at`)
- `live_card_endpoints` (`id`, `workspace_id`, `name`, `webhook_url`, `signing_secret_encrypted`, `cache_ttl_seconds`, `timeout_ms`, `enabled`)

#### Domain 6 — Automation, SLAs & Webhooks

- `workflows` (`id`, `workspace_id`, `name`, `trigger_type`, `yaml_source`, `definition_json`, `enabled`, `version`, `updated_at`)
- `sla_policies` (`id`, `workspace_id`, `name`, `conditions_json`, `targets_by_priority_json`, `business_hours_id`, `enabled`)
- `macros` (`id`, `workspace_id`, `title`, `shortcut`, `body_markdown`, `actions_json`, `visibility` [`personal`, `workspace`])
- `webhook_endpoints` (`id`, `workspace_id`, `url`, `events_text[]`, `signing_secret_encrypted`, `enabled`, `failure_count`)
- `webhook_deliveries` (`id`, `workspace_id`, `endpoint_id`, `event_id`, `event_type`, `payload_json`, `status` [`pending`, `delivered`, `dlq`], `attempt_count`, `last_status_code`, `last_error`, `next_retry_at`)

#### Domain 7 — External Integrations & Channels

- `channel_connections` (`id`, `workspace_id`, `provider` [`email_webhook`, `email_imap_smtp`, `slack`, `discord`, `whatsapp`], `name`, `config_encrypted`, `status`, `last_health_check_at`)
- `external_thread_links` (`id`, `workspace_id`, `conversation_id`, `provider` [`slack`, `discord`, `github`, `linear`], `external_id`, `external_url`, `meta_json`)

#### Domain 8 — Analytics Rollups & Audit Logs

- `analytics_hourly_metrics` (`workspace_id`, `bucket_hour`, `channel`, `conversations_opened`, `conversations_resolved`, `ai_deflected`, `human_escalated`, `frt_sum_ms`, `frt_count`, `res_sum_ms`, `res_count`, `sla_met_count`, `sla_breach_count`, `ai_tokens_total`, `ai_cost_usd_sum`, `csat_sum`, `csat_count`)
- `audit_logs` (`id`, `workspace_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `metadata_json`, `ip_address`, `created_at`) — append-only; exportable to SIEM in `/ee`.

---

## 4. Security, Privacy & Compliance Architecture

1. **Tenant Isolation (RLS + App Guard):**
   - Non-superuser `subiza_app` Postgres role with `FORCE ROW LEVEL SECURITY` on all tenant tables.
   - Elysia middleware extracts authenticated `workspaceId` from Better Auth session or scoped API key and binds `withWorkspace(workspaceId)` for the request lifecycle.
   - Automated cross-tenant integration tests attempt direct queries across Workspace A and Workspace B on every endpoint and table in CI.
2. **Authentication & RBAC (Better Auth):**
   - Passwords hashed with **Argon2id**; HTTP-only, `SameSite=Lax`, `Secure` session cookies; Magic Links; TOTP MFA; workspace role guards (`owner`, `admin`, `agent`, `viewer`) enforced at Elysia route plugins.
   - Public widget endpoints use separate workspace-scoped ephemeral contact JWTs + optional HMAC-SHA256 `userHash` verification.
3. **Secrets at Rest (AES-256-GCM Envelope Encryption):**
   - All BYOK LLM keys, SMTP/IMAP passwords, MCP auth headers, webhook secrets, and HMAC secrets are encrypted using `SUBIZA_ENCRYPTION_KEY` with key-version prefixes (`v1:iv:tag:ciphertext`) and an AAD binding to `workspace_id` so ciphertext cannot be transplanted across tenants. Supports zero-downtime key rotation via `SUBIZA_ENCRYPTION_KEYS_PREVIOUS`.
4. **Outbound SSRF Protection:**
   - Every outbound fetch for MCP servers, Live Customer Cards, workflow HTTP actions, webhook deliveries, and the URL/Sitemap crawler resolves DNS first, validates all returned IPs against private/link-local/loopback/metadata CIDR blocks (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `::1`, `fc00::/7`), re-checks across redirects, and pins the resolved IP on the connection (respecting an explicit `SUBIZA_SSRF_ALLOWLIST` env var for self-hosted internal services).
5. **Inbound Content & Attachment Safety:**
   - Inbound HTML emails are sanitized with a strict allowlist parser (stripping `<script>`, `<iframe>`, `on*` handlers, remote tracking pixels optional) before rendering; Markdown uses safe URL schemes (`http`, `https`, `mailto`) with `rel="noopener noreferrer nofollow"`.
   - File uploads enforce configurable MIME/extension allowlists, magic-byte inspection, max size caps, and `Content-Disposition: attachment` / `X-Content-Type-Options: nosniff` headers.
6. **Optional PII Redaction Layer:**
   - Workspace-toggleable pre-LLM scrubber strips credit cards (Luhn-validated), SSNs, bearer tokens/API keys, and optional emails/phones into reversible placeholders (`[EMAIL_1]`) before sending conversation context to external BYOK providers.
7. **GDPR & Data Lifecycle:**
   - Configurable automated retention jobs (`pg-boss` cron) purge expired attachments or closed threads.
   - **One-Click GDPR Export:** Generates a signed JSON + attachments archive for a contact.
   - **One-Click GDPR Erasure:** Deletes PII (`name`, `email`, `phone`, `attributes_json`), deletes contact identities and attachments, scrubs personal message bodies or replaces with `[REDACTED_GDPR]`, and preserves anonymized aggregate analytics counts.

---

## 5. Detailed Subsystem Specifications

### 5.1 Featherweight Web Widget & Companion SDKs

- **Two-Stage Loading (`@subiza/widget`):**
  1. `loader.js` (`< 3 KB` gzipped): Parses `workspaceId`, optional `userId`/`userHash`, theme tokens, and locale; queues `window.Subiza(...)` calls; mounts an isolated Shadow DOM host (`mode: 'open'` or `'closed'`) with the floating launcher button using Constructable Stylesheets (`adoptedStyleSheets`) so host CSP (`style-src` without `unsafe-inline`) and host CSS never break.
  2. `chat.js` (`< 12 KB` gzipped): Lazy-loaded via dynamic ES import on launcher click, unread proactive ping, or `Subiza('open')`. Built with Preact + TypeScript, supporting live streaming AI tokens, typing indicators, attachment uploads, inline Help Center article search/previews, CSAT cards, and full RTL/multi-language strings.
- **Identity & Offline Resilience:**
  - `userHash = HMAC_SHA256(workspace_hmac_secret, external_user_id)` verified server-side before restoring history or triggering contact merge.
  - WebSocket reconnect uses exponential backoff with jitter and `last_seen_seq` cursor replay.
- **Companion SDKs:**
  - `@subiza/react`: Typed `<SubizaProvider>` and `useSubiza()` hook wrapping `loader.js` safely for Next.js/Vite/Remix SSR.
  - `@subiza/react-native`: Expo-compatible lightweight native chat sheet + attachment picker + Expo Push Notification token registration.

### 5.2 Realtime WebSocket Protocol & Optimistic State Sync

- **Transport:** ElysiaJS native `uWebSockets` endpoint (`/ws/agent` and `/ws/widget`).
- **Channel Multiplexing & Pub/Sub:**
  - Single-node default uses Postgres `LISTEN/NOTIFY` bridged to an in-memory room map (`ws:{workspaceId}`, `conv:{conversationId}`).
  - Multi-node scale-out flips `PUBSUB_DRIVER=valkey` with identical envelope semantics.
- **Typed Delta Protocol:**
  - Events: `timeline.event.created`, `conversation.updated`, `presence.viewing`, `presence.typing`, `ai.token.delta`, `tool.approval.requested`, `sync.required`.
  - Every `timeline_event` carries a workspace-monotonic `seq_num`. On reconnect, the client sends `{ type: "sync", lastSeq }` and receives missed deltas in one batch (falling back to HTTP query invalidation if gap exceeds 500 events).
- **Backpressure & Slow-Consumer Protection:**
  - Heartbeat ping/pong every 25 s; outbound per-socket send buffer cap drops stale ephemeral typing/presence frames first and closes dead sockets cleanly to preserve memory under 10k concurrent connections.
- **Frontend State (`apps/platform`):**
  - **TanStack Query:** Owns conversation lists, timelines, KB, and optimistic mutations (instant UI update on Resolve/Snooze/Assign/Reply with automatic rollback on server error).
  - **Zustand:** Owns ephemeral UI state (`selectedConversationId`, split-pane widths, `Cmd+K` palette open state, unsent composer drafts per conversation, active presence map).

### 5.3 BYOK AI Engine, Hybrid RAG & MCP Tool Runner

#### Hybrid Retrieval Pipeline (Reciprocal Rank Fusion)

Pure vector search misses exact SKU numbers, HTTP codes, and CLI flags; pure lexical search misses synonyms. Subiza executes one parallel SQL CTE combining `halfvec` cosine similarity and `tsvector` + `pg_trgm` lexical ranking, merged via Reciprocal Rank Fusion (RRF):

$$\text{RRF}(d) = \sum_{r \in R} \frac{1}{k + r(d)}$$

where $k = 60$ and $r(d)$ is the 1-based rank of chunk $d$ in retrieval list $r$ (semantic vector top-30 and lexical full-text top-30). Top 5–8 chunks with parent article metadata are returned in `< 20 ms`.

#### Multi-Model Cost Routing (100% BYOK via Vercel AI SDK)

Workspaces plug in keys for **OpenAI, Anthropic, Google Gemini, OpenRouter, or self-hosted Ollama/vLLM** and map models to three tiers:

1. **Router / Classifier Tier (Ultra-fast/cheap):** Language detection, intent classification, sentiment scoring, urgent triage.
2. **Support Agent Tier (Fast frontier):** Grounded RAG answers, multi-turn clarification, and MCP tool invocation.
3. **Copilot / Escalation Tier (High-reasoning):** Complex agent draft generation, deep thread summaries, and troubleshooting plans.

#### Progressive Autonomy, Structured Output & MCP Safety Policies

- **Modes:** Per-channel or per-topic setting: `off` | `copilot_only` | `autonomous`.
- **Zod Structured Output Contract:**
  `{ reply_markdown, confidence (0..1), citations: [{ article_id, chunk_id, title, excerpt }], sentiment, detected_language, escalate, escalation_reason }`
- **Confidence & Sentiment Handoff:** When `confidence < threshold` (default `0.75`), sentiment is strongly negative, the customer requests a human, or citations are empty for a knowledge question, Subiza automatically transitions status to `open`, routes via workflows, and pins a **3-bullet internal summary** for the human agent.
- **MCP Tool Runner (`@modelcontextprotocol/sdk`):**
  - Supports **Streamable HTTP** (spec-current) and **HTTP+SSE** transports.
  - Discovers tools into workspace registry; admins assign per-tool policies:
    - `auto_allow`: Read-only tools (order lookup, plan status, entitlement check).
    - `require_approval`: Mutating tools (refund, cancel subscription, reset MFA). Pauses AI execution, creates a `tool_approval_request` timeline event rendered as an **inline Approve / Edit Args / Reject card** in the inbox, and resumes once approved by an authorized agent.
    - `disabled`: Hidden from LLM context.
  - **Argument Guardrails:** Optional Zod bounds per tool parameter (e.g., `amount <= 100`, `currency === 'USD'`), enforced server-side before execution even if the LLM attempts to exceed them.
  - **Full `ai_trace` Telemetry:** Every AI turn persists retrieved chunk IDs, prompt/completion tokens, cache hits, estimated USD cost, latency, and MCP tool I/O.

### 5.4 Omnichannel & First-Party Engineering Integrations

| Channel / Connector               | Architecture & Key Behaviors                                                                                                                                                                                                                                                                                                                                                                                          |
| :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Email (First-Class Dual Mode)** | `EmailChannelAdapter`: supports **Webhook/API** (Resend, Postmark, Mailgun, AWS SES, Emailit, Cloudflare Email Workers) AND **SMTP outbound + IMAP IDLE/polling worker** for zero-third-party self-hosting. Multi-heuristic threading (`In-Reply-To` → `References` → signed `reply+<token>@` subaddress), HTML sanitization, quoted-reply & signature stripping (`talon`-style parser), DKIM/SPF setup verification. |
| **Slack Connect**                 | Bidirectional sync mapping shared customer Slack channels/threads into Subiza conversations (`external_thread_links`), preserving thread replies, files, and emoji reactions; internal notes stay strictly inside Subiza.                                                                                                                                                                                             |
| **Discord**                       | Support forum/thread bridge creating a Subiza conversation per support thread with synced replies and resolution state.                                                                                                                                                                                                                                                                                               |
| **GitHub Issues & Linear**        | Two-way issue linking directly from the inbox (`Cmd+K` → Link/Create Issue). Displays live issue status badge in conversation sidebar and optionally re-opens or posts an internal note when the linked engineering issue is closed.                                                                                                                                                                                  |
| **WhatsApp Cloud API (Pack)**     | Meta webhook ingestion, media download into Subiza storage, 24-hour customer service window tracker, and approved template message triggers.                                                                                                                                                                                                                                                                          |

### 5.5 Live Customer Cards & API-First Developer Platform

- **OpenAPI 3.1 + Scalar + Eden Treaty:** Every Elysia route validates via Zod and automatically emits OpenAPI 3.1 specs served at `/docs` via Scalar, while `apps/web` consumes end-to-end typed `Eden Treaty` clients.
- **Standard Webhooks Outbound Dispatcher:** Signs payloads per the `Standard Webhooks` spec (`webhook-id`, `webhook-timestamp`, `webhook-signature` HMAC-SHA256), with `pg-boss` exponential backoff retries, circuit-breaking for dead endpoints, delivery logs, and manual DLQ replay.
- **Live Customer Context Cards:**
  - On conversation open, Subiza fires a cached `POST` (with `stale-while-revalidate` TTL + 3 s timeout + SSRF check) signed with the workspace's card secret containing `{ contact_id, external_id, email, conversation_id }`.
  - Renders declarative JSON blocks (`header`, `key_value`, `badge`, `divider`, `link_button`, `action_button`) in the right-hand sidebar without forcing teams to replicate their production database into Subiza.

### 5.6 Structured Workflow & SLA Engine (`packages/workflows`)

- **Event-Driven Pipeline Model:** `trigger → conditions (AND/OR groups) → ordered actions / conditional branches`.
- **1-to-1 YAML/JSON GitOps:** Validated with Zod; editable in a crisp Linear-style builder UI or version-controlled in Git via `@subiza/cli` (`subiza sync`).
- **Triggers:** `conversation.created`, `timeline_event.created`, `conversation.status_changed`, `ai.escalated`, `sla.warning`, `sla.breached`, `manual_macro`.
- **Actions:** Assign agent/team (round-robin or load-balanced), add/remove tags, set priority, reply with template, trigger AI agent, send signed HTTP webhook, invoke approved macro, notify Slack/PagerDuty.
- **SLA Policies:** Priority-aware First Response Time (FRT) and Resolution Time targets calculated against **workspace business hours & holidays**, emitting `sla_warning` (e.g., at 80% elapsed) and `sla_breach` timeline events.

```yaml
# Example Subiza Workflow (GitOps-compatible)
version: 1
name: "Enterprise Urgent Escalation"
enabled: true
trigger: "conversation.created"
conditions:
  all:
    - field: "contact.attributes.plan"
      op: "equals"
      value: "enterprise"
    - any:
        - field: "ai.sentiment"
          op: "equals"
          value: "negative"
        - field: "conversation.priority"
          op: "in"
          value: ["urgent", "high"]
actions:
  - type: "assign_team"
    team_slug: "tier-2-engineering"
    strategy: "load_balanced"
  - type: "add_tags"
    tags: ["enterprise", "priority-triage"]
  - type: "send_slack_alert"
    channel: "#support-escalations"
```

### 5.7 Bun-Native SSR Help Center & Custom Domains

- **Rendering:** `react-dom/server` inside ElysiaJS renders clean, accessible semantic HTML for collections, articles, search results, and home pages.
- **Caching:** Markdown → HTML + Shiki syntax-highlighted code blocks are compiled on publish (`compiled_html_cache`) and served via an in-memory LRU + `ETag` / `Cache-Control` layer (`< 15 ms` TTFB), invalidated immediately via `LISTEN/NOTIFY` on article updates.
- **Multi-Tenant Custom Domains:** `Host`-header lookup resolves `help.acme.com` → workspace Help Center. Self-hosters use the bundled `Caddyfile` for automatic Let's Encrypt TLS; Cloud uses Cloudflare for SaaS.
- **Public & Private Portals:** Supports public SEO-indexed docs (`sitemap.xml`, `robots.txt`, dynamic OG metadata) and JWT/session-gated private portals for B2B customers.
- **AI-Native Endpoints:** Automatically serves `/llms.txt` (structured index of published articles) and `/articles/:slug.md` (raw Markdown) for coding agents and external AI consumers.

### 5.8 Analytics Rollups, CSAT, First-Run Wizard, CLI & Importers

- **Incremental Postgres Rollups (`< 30 ms` Queries):** `pg-boss` aggregates `timeline_events`, `conversations`, `ai_usage_ledger`, and `csat_ratings` into `analytics_hourly_metrics` and `analytics_daily_metrics`—tracking Volume, Median/p95 FRT, Resolution Time, SLA Attainment %, AI Deflection Rate, BYOK Token Spend, and CSAT Score without external analytics databases.
- **Built-In CSAT:** Triggered automatically after `status = resolved` (configurable delay) as an interactive 1–5 card inside the widget or signed one-click rating links in email footers.
- **First-Run Web Wizard:** On clean boot with zero workspaces, `/setup` guides owner creation → workspace setup → copy-paste widget snippet with a live "Ping Detected!" verifier → optional BYOK key or email adapter test.
- **`@subiza/cli`:** `subiza dev`, `subiza doctor`, `subiza db backup/restore`, `subiza docs push` (sync local Markdown folder to Help Center), and `subiza workflows sync` (validate & push YAML workflows).
- **Migration Importers (`pg-boss`):** Idempotent batch importers for **Intercom** and **Chatwoot** exports/APIs (contacts, conversations, message history, tags, and KB articles).

---

## 6. UI/UX Design System & Interaction Specification

### 6.1 Split-Personality Visual System

- **Shared Design Tokens:**
  - `packages/shared/src/design-tokens.ts` is the canonical product token source. It defines the approved gold primary (`#D6A829`), accessible primary foreground (`#181207`), neutral/status scales, semantic light/dark colors, typography, radius, shadows, motion, widget tokens, and email tokens.
  - Platform CSS variables are generated from the shared module into `apps/platform/src/styles/tokens.generated.css`; `bun run check:tokens` must pass so the TypeScript source and CSS cannot drift.
- **Agent Inbox (Precision Workspace):**
  - **Tokens:** Neutral zinc-like surfaces (`#0B0C0E` dark / `#FAFAFA` light), crisp `1px` borders, subtle gold focus rings, tabular-numeral timestamps/token costs, and semantic statuses (`success` resolved, `warning` snoozed/approval, `destructive` SLA breach/error, `info` pending AI). Components consume semantic utilities such as `bg-primary`, `text-primary-text`, `bg-muted`, and `border-border` rather than raw palette colors.
  - **Component Stack:** Tailwind CSS v4 + Shadcn UI (Radix primitives) + modular `apps/platform/src/components/<domain>/` subfolders (`inbox/`, `composer/`, `sidebar/`, `command-palette/`, `ai-trace/`, `workflows/`, `analytics/`, `settings/`).
- **Widget & Help Center (Warm, Brandable Customer Surfaces):**
  - The widget defaults to the same gold brand color. Workspace-configurable primary color, border radius, custom logo, greeting copy, and clean Apple/Stripe-inspired typography remain supported; the widget resolves malformed overrides safely and chooses a dark or white foreground by WCAG contrast so brand-colored text surfaces remain readable.
  - Transactional email uses shared `EMAIL_TOKENS` as inline styles for reliable rendering across Gmail, Outlook, and Apple Mail. Gold buttons use the dark token foreground rather than white text.

### 6.2 Three-Pane Agent Inbox Anatomy & Keyboard Map

- **Pane 1 (Left Rail — 240 px collapsible):** Views (`My Inbox`, `Unassigned`, `Pending AI`, `Snoozed`, `All Open`, `Resolved`), Teams, Saved Filters, Help Center & Workflow links.
- **Pane 2 (Conversation List — 340 px):** Dense scannable rows (Channel badge, Contact, Subject/Snippet, SLA countdown pill, AI badge, Assignee avatar, Relative time). Virtualized list for 10k+ threads.
- **Pane 3 (Timeline + Tiptap Composer — flex) & Context Inspector (Right 320 px collapsible):**
  - **Timeline:** Chronological messages, internal notes (distinct amber tint), collapsible `ai_trace` drawers (chunks, tokens, cost, latency), inline MCP **Approve / Edit Args / Reject** cards, and linked GitHub/Linear badges.
  - **Presence & Collision Prevention:** Real-time "Alice is viewing" / "Alice is typing..." avatars in the header via ephemeral WebSocket heartbeats.
  - **Tiptap Rich-Markdown Composer:** Slash commands (`/` for macros & KB article insertion), `@mentions` for teammates in internal notes, drag/paste image & file uploads, code blocks, and one-click "AI Draft (Copilot)" pill.

#### Core Keyboard Shortcuts (`?` opens cheat-sheet modal)

| Key            | Action                       | Key                | Action                                         |
| :------------- | :--------------------------- | :----------------- | :--------------------------------------------- |
| `Cmd/Ctrl + K` | Open `cmdk` Command Palette  | `R` / `N`          | Focus Public Reply / Internal Note composer    |
| `J` / `K`      | Next / Previous conversation | `Cmd/Ctrl + Enter` | Send reply (or Send & Resolve with `Shift`)    |
| `E`            | Resolve conversation         | `H`                | Snooze (`1h`, `tomorrow`, `next week`, custom) |
| `A`            | Assign agent or team         | `L`                | Add/remove labels                              |
| `G then I`     | Jump to My Inbox             | `Cmd/Ctrl + .`     | Toggle right-hand Customer Context Inspector   |

### 6.3 Motion, Accessibility & Localization

- **Motion:** Crisp 150–200 ms ease-out transitions on popovers, command palette, and drawer reveals; respects `@media (prefers-reduced-motion: reduce)` everywhere.
- **Accessibility:** WCAG 2.1 AA contrast across dark and light modes, full keyboard focus management, `aria-live="polite"` announcements for incoming messages and toast feedback.
- **Localization & RTL:**
  - **Widget & Help Center:** Full i18n + CSS logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `dir="rtl"`) supporting Arabic, Hebrew, French, Spanish, Kinyarwanda, German, etc. out of the box.
  - **Agent Inbox:** Ships in English first with all UI strings wrapped via Lingui macros (`Trans` / `t`) so full dashboard localization is drop-in without refactoring.

---

## 7. Open-Core Licensing, `/ee` Seam & Commercialization

| Tier / Feature Area        | Apache-2.0 Core (Free & Unlimited Self-Hosted)                                  | `/ee` Commercial & Managed Cloud                                                                      |
| :------------------------- | :------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------- |
| **Seats & Conversations**  | Unlimited agents, unlimited conversations                                       | Managed Cloud flat plans (e.g., Starter Free / Growth \$39 / Scale \$129)                             |
| **Core Channels & Widget** | `< 15 KB` Widget, Email (Webhook/SMTP/IMAP), Slack, Discord, WhatsApp, Expo SDK | White-label removal of "Powered by Subiza"                                                            |
| **AI & Automation**        | Unlimited BYOK AI, Hybrid RAG, MCP + Approvals, Workflows, SLAs, Live Cards     | Optional near-cost Managed AI Credits (no BYOK setup required on Cloud)                               |
| **Help Center & API**      | SSR Help Center + Custom Domains + `llms.txt`, OpenAPI 3.1, Standard Webhooks   | Multi-region Cloud CDN / Cloudflare for SaaS automation                                               |
| **Security & Governance**  | Better Auth (Argon2id, MFA, Magic Links, OAuth), standard RBAC, GDPR tools, RLS | SAML 2.0 / OIDC Enterprise SSO, SCIM provisioning, custom granular RBAC, immutable SIEM audit exports |

**Code Isolation Rule:** Core packages must never statically import from `ee/`. Enterprise capabilities register via a clean runtime plugin hook (`registerEnterprisePlugins(app)`) only when `SUBIZA_LICENSE_KEY` validates cleanly and the `ee/` workspace is present. Removing `ee/` leaves a 100% functional, cleanly compiling Apache-2.0 repository.

---

## 8. Dependency-Ordered Milestone Roadmap (`M0`–`M7`)

Every milestone produces a runnable, tested slice. No milestone starts until its prerequisite exit criteria pass CI.

### `M0` — Foundation, Monorepo, DB/RLS & Auth

- **Prerequisites:** None.
- **Deliverables:**
  - Bun Workspaces monorepo (`apps/server`, `apps/web`, `packages/db`, `packages/shared`, `packages/auth`) + Biome + strict `tsconfig.base.json`.
  - `docker-compose.yml` (`subiza-app` + `pgvector/pgvector:pg17`), `AUTO_MIGRATE=true` with `pg_advisory_lock`, `/health/live`, `/health/ready`, Pino logging.
  - Drizzle schema for Tenancy/Auth + non-superuser `subiza_app` Postgres role + RLS policies + `withWorkspace()` + `UUIDv7` typed IDs + AES-256-GCM crypto helpers.
  - Better Auth integration (email/password, Magic Links, TOTP MFA, Organizations/RBAC, API Keys) + First-Run Setup Wizard (`/setup`).
- **Exit Criteria:** `docker compose up` boots in `< 3 min` under `350 MB` idle RAM; cross-tenant RLS test suite passes against ephemeral Postgres; CI runs `tsc`, Biome, and `bun test`.

### `M1` — Realtime Core, `< 15 KB` Widget & Precision Inbox MVP

- **Prerequisites:** `M0`.
- **Deliverables:**
  - `conversations`, `timeline_events` (with monotonic `seq_num`), `contacts`, `contact_identities`, and transactional anonymous-to-authenticated merge.
  - ElysiaJS `uWebSockets` gateway (`/ws/agent`, `/ws/widget`), Postgres `LISTEN/NOTIFY` pub/sub bridge, `last_event_id` catch-up, and `LocalDiskStorage` + `S3Storage` attachment driver.
  - `@subiza/widget` (`loader.js` + lazy `chat.js` via Preact, Shadow DOM, Constructable Stylesheets, HMAC-SHA256 verification, i18n/RTL) + `@subiza/react`.
  - Agent Inbox SPA (`apps/web`): 3-pane layout, dark/light theme, TanStack Query optimistic mutations, Zustand drafts/UI state, Tiptap composer, `cmdk` palette, keyboard shortcuts (`J/K/E/H/A/R/N`), and live viewing/typing collision presence.
- **Exit Criteria:** CI enforces widget `< 15 KB` gzipped; Playwright verifies host-page Shadow DOM isolation, anonymous-to-HMAC contact merge, and `< 50 ms` API roundtrip between widget and inbox.

### `M2` — Bi-Directional Email Channel

- **Prerequisites:** `M1`.
- **Deliverables:**
  - `packages/channels` `EmailChannelAdapter`: inbound webhooks (Resend, Postmark, Mailgun, SES, Emailit) + outbound SMTP/API + IMAP IDLE/polling worker.
  - `email_thread_refs` multi-heuristic threading (`In-Reply-To` → `References` → signed `reply+<token>@`), HTML sanitizer, and quoted-reply/signature stripper.
  - Inbox email composer enhancements (subject line, CC/BCC, inline attachments, HTML/Markdown preview).
- **Exit Criteria:** Unit and integration tests pass across Outlook, Gmail, and Apple Mail fixture threads without creating duplicate conversations or leaking raw HTML/XSS.

### `M3` — Bun-Native SSR Help Center & Hybrid RAG Knowledge Base

- **Prerequisites:** `M1`.
- **Deliverables:**
  - `kb_sources`, `kb_collections`, `kb_articles`, `kb_chunks`, and dimension-agnostic `kb_chunk_embeddings` (`halfvec` HNSW + `tsvector` + `pg_trgm`).
  - `pg-boss` ingestion & Markdown-aware chunking pipeline supporting Native KB, GitHub Docs Sync (webhook + repo pull), PDF/Markdown uploads, and SSRF-safe URL/Sitemap crawler.
  - Bun-native React SSR Help Center (`apps/server`), Shiki + LRU/ETag cache (`< 15 ms` TTFB), `Host`-header custom domain routing + `Caddyfile`, public/private portals, RTL support, `sitemap.xml`, `llms.txt`, and `.md` endpoints.
  - Zero-downtime background re-indexing flow when changing BYOK embedding models.
- **Exit Criteria:** Hybrid RRF retrieval returns accurate top-k results for both semantic queries and exact error codes in `< 20 ms`; switching embedding dimension (e.g., 1536d → 768d) re-indexes cleanly with zero query downtime.

### `M4` — BYOK AI Engine, Agent Copilot & MCP Tool Runner

- **Prerequisites:** `M3`.
- **Deliverables:**
  - `packages/ai`: Vercel AI SDK multi-provider registry (OpenAI, Anthropic, Gemini, OpenRouter, Ollama/vLLM) with 3-tier routing (Router, Support Agent, Copilot).
  - Optional PII redactor before external LLM calls; Zod structured output contract with mandatory citations and confidence/sentiment handoff (+ 3-bullet pinned internal summary).
  - `@modelcontextprotocol/sdk` client (Streamable HTTP & HTTP+SSE) with SSRF guard, tool registry, `auto_allow` / `require_approval` / `disabled` policies, Zod arg guardrails, inline inbox Approve/Edit/Reject cards, and `ai_usage_ledger` + collapsible `ai_trace` inspector.
- **Exit Criteria:** Playwright tests verify autonomous RAG reply with citations, automatic low-confidence human escalation, and an end-to-end `require_approval` MCP tool flow pausing until agent approval.

### `M5` — Developer Platform, Live Cards, Workflows & Engineering Integrations

- **Prerequisites:** `M1`, `M4`.
- **Deliverables:**
  - OpenAPI 3.1 + Scalar docs (`/docs`), `Standard Webhooks` signed outbound dispatcher with `pg-boss` retries & DLQ replay UI, and scoped REST API keys.
  - Declarative **Live Customer Cards** (HMAC-signed `POST`, TTL/SWR cache, SSRF guard, sidebar JSON block renderer).
  - `packages/workflows`: Structured rule/branching pipeline engine, SLA policy engine (business hours + warning/breach events), canned macros, Linear-style builder UI, and 1-to-1 YAML import/export.
  - First-party engineering connectors: **Slack Connect**, **Discord**, **GitHub Issues**, and **Linear Issues**.
- **Exit Criteria:** YAML workflows validate via Zod and execute deterministically on ticket creation/escalation; Live Card timeouts degrade gracefully in the sidebar without blocking inbox rendering.

### `M6` — Omnichannel Packs (WhatsApp + Expo SDK), Analytics, CSAT & GDPR

- **Prerequisites:** `M2`, `M5`.
- **Deliverables:**
  - Modular **WhatsApp Cloud API** pack (media sync, 24h window enforcement, templates) and **Proactive Widget Triggers** (URL/time/event rules).
  - `@subiza/react-native` Expo SDK with push notification hooks.
  - Incremental `pg-boss` Postgres rollups (`analytics_hourly_metrics`, `analytics_daily_metrics`) + fast `< 30 ms` Analytics Dashboard (Volume, FRT, Resolution, SLA %, AI Deflection %, BYOK Token Spend).
  - Post-resolution CSAT (widget + email one-click), configurable retention jobs, and one-click GDPR export & cryptographic erasure.
- **Exit Criteria:** Analytics queries execute in `< 30 ms` on 100k synthetic events; GDPR erasure passes verification confirming zero remaining contact PII while preserving aggregate rollup totals.

### `M7` — CLI, Importers, `/ee` Hardening, Benchmarks & v1.0 Launch

- **Prerequisites:** `M6`.
- **Deliverables:**
  - `@subiza/cli` (`dev`, `doctor`, `db backup/restore`, `docs push`, `workflows sync`).
  - `pg-boss` migration importers for **Intercom** and **Chatwoot**.
  - `/ee` module isolation verification (SAML/OIDC SSO, SCIM, custom RBAC, SIEM audit export, white-label toggle) + build test proving Core runs cleanly without `/ee`.
  - Scale-out validation (`PUBSUB_DRIVER=valkey`, `STORAGE_DRIVER=s3`, `SUBIZA_ROLE` split) + Coolify/Dokploy/Railway/Fly.io templates + S3 `pg_dump` backup recipe.
  - `k6` soak & load benchmark (`10,000` idle WS + `200 msg/s` at `< 50 ms` p95 on 2 vCPU / 2 GB RAM) + full security/XSS/SSRF audit.
- **Exit Criteria:** All CI quality, bundle, RAM, RLS, E2E, and `k6` performance gates pass green on release tag `v1.0.0`.

---

## 9. Engineering Standards, Testing & Observability

### 9.1 Coding Conventions & Architecture Rules

- **Language & Toolchain Baseline:** Strict TypeScript 7 (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Biome v2, Vite 8, and **Zod v4** as the single source of truth for API schemas (Elysia Standard Schema), forms (React Hook Form), workflow YAML, and AI SDK structured outputs. Prefer interfaces over type aliases; avoid enums in favor of `as const` maps.
- **ElysiaJS Backend Structure (`apps/server`):** Follow Elysia v2 (`2.0.0-rc.*` with `.get(path, options, handler)`, macro `derive`, `@elysia/*` plugins) and the official [ElysiaJS Best Practice](https://elysiajs.com/essential/best-practice.html) feature-module layout: `src/modules/<feature>/` containing `index.ts` (Elysia controller using uninterrupted method chaining `.get().post()` and HTTP status/cookie handling), `service.ts` (HTTP-decoupled pure functions with zero `elysia` imports), and `model.ts` (request/response DTO Zod schemas & inferred types), alongside `src/plugins/` and `src/libs/`. Separate `src/app.ts` composition from `src/index.ts` startup.
- **Functions & Structure:** Use `function` declarations for pure functions and React components (named exports); follow RORO (Receive an Object, Return an Object) for multi-parameter helpers; handle errors/preconditions early with guard clauses; omit unnecessary semicolons/braces per project Biome config.
- **Frontend Organization:** Organize `apps/web/src/components/` into domain subfolders (`inbox/`, `composer/`, `ui/` for Shadcn primitives, etc.) to keep files small and focused. Use Zustand for client UI/draft state, TanStack Query for server state, and keep `useEffect` minimal.
- **Code Clarity:** Add concise, purposeful comments explaining _why_ non-obvious invariants exist (e.g., deadlock-free lock ordering during contact merge, RLS session binding, SSRF IP pinning).

### 9.2 Automated CI Quality Gate Matrix

| Gate                 | Tooling                            | Failure Condition                                                                   |
| :------------------- | :--------------------------------- | :---------------------------------------------------------------------------------- |
| **Static Checks**    | `tsc --noEmit` + `biome check`     | Any type error, unused import, or lint/format violation                             |
| **Unit & Domain**    | `bun test`                         | Any failure in RRF math, email threading, HMAC, AES-GCM, workflow DAG, PII redactor |
| **Tenant Isolation** | `bun test` + ephemeral Postgres 17 | Any cross-tenant read/write leak under `subiza_app` RLS role                        |
| **E2E Suite**        | Playwright                         | Widget CSS/CSP failure, chat ↔ inbox sync failure, AI/MCP approval regression       |
| **Budget Gates**     | Bundle analyzer + Docker stats     | `widget` > `15 KB` gzipped or 2-container idle RAM > `350 MB`                       |
| **Load Benchmark**   | `k6` (nightly & pre-release)       | p95 ingestion > `50 ms` or dropped events at `10k` WS / `200 msg/s`                 |

### 9.3 Observability & Operations

- **Endpoints:** `/health/live` (process alive), `/health/ready` (Postgres + `pg-boss` + Valkey/S3 checks), and Prometheus `/metrics` (active WebSockets, `pg-boss` queue depth/failures, API p95 latency, AI tokens/cost, webhook DLQ count).
- **Tracing & Logs:** Structured Pino JSON logs carrying `request_id`, `workspace_id`, and `conversation_id` (zero PII in logs). Optional OpenTelemetry OTLP exporter (`OTEL_EXPORTER_OTLP_ENDPOINT`) traces HTTP → Postgres → LLM → MCP hops.
- **Backups:** Documented sidecar cron recipe performing compressed `pg_dump` + S3/R2 upload with restore verification in `@subiza/cli`.

---

## 10. Technical Risk Register & Concrete Mitigations

| Risk                                       | Failure Mode                                                               | Concrete Mitigation                                                                                                                                                    |
| :----------------------------------------- | :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **RLS + Connection Pooler Leakage**        | `SET` persists across pooled connections and leaks tenant context          | Mandatory `SET LOCAL app.workspace_id` inside a transaction (`withWorkspace`) + non-superuser DB role (`FORCE ROW LEVEL SECURITY`) + CI cross-tenant tests.            |
| **BYOK Embedding Model Switches**          | Switching OpenAI (1536d) ↔ Gemini (768d) ↔ 3072d breaks vector queries     | Dimension-agnostic `kb_chunk_embeddings` with partial `halfvec` HNSW indexes + atomic dual-write/`is_active` swap via `pg-boss`.                                       |
| **Email Threading & Auto-Reply Loops**     | Outlook/Apple Mail strips headers or vacation responders loop with AI      | Multi-heuristic threading (`In-Reply-To` → `References` → `reply+<token>@`), `Auto-Submitted` / `Precedence: bulk` loop suppression, and rate-limited AI auto-replies. |
| **Indirect Prompt Injection (RAG/MCP)**    | Malicious customer text or poisoned web page triggers mutating MCP tools   | Strict system/data delimiter framing, mandatory `require_approval` for all mutating MCP tools, server-side Zod argument guardrails, and SSRF validation.               |
| **Host Page CSP / Mobile Viewport Quirks** | Host site blocks inline widget styles or iOS virtual keyboard hides input  | Open/closed Shadow DOM + Constructable Stylesheets (`adoptedStyleSheets`, zero `unsafe-inline`) + `visualViewport` resize handling inside `chat.js`.                   |
| **WebSocket Slow-Consumer OOM**            | 10k flaky mobile sockets back up server RAM during traffic spikes          | Per-socket bounded outbound queue; drop ephemeral typing/presence frames first and close stalled sockets so clients reconnect cleanly via `last_event_id`.             |
| **IMAP `UIDVALIDITY` Resets**              | Self-hosted IMAP server resets mailbox UIDs and duplicates or skips emails | Persist `(uidvalidity, last_uid)` + `Message-ID` dedup check against `email_thread_refs` on every ingested message.                                                    |
| **Multi-Replica Migration Races**          | Two containers boot simultaneously with `AUTO_MIGRATE=true`                | Acquire Postgres `pg_advisory_lock` around startup migrations so replicas wait cleanly for schema convergence.                                                         |
