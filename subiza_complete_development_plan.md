# Subiza — Complete Development Plan

**Project Name:** Subiza _(Kinyarwanda: "answer" / "reply")_  
**Vision:** A high-performance, ultra-lightweight, AI-native, and self-hostable customer support platform built for modern product and engineering teams.  
**Core Thesis:** Deliver Linear-grade inbox speed, a sub-15 KB embeddable widget, zero-markup BYOK + MCP agentic AI, and a two-container (<350 MB RAM idle) self-hosted footprint that replaces both expensive legacy SaaS (Intercom, Zendesk) and resource-heavy open-source suites (Chatwoot).

---

## 1. Product Pillars & Performance Budgets

Every architectural and product decision in Subiza is anchored to five measurable engineering budgets:

| Pillar                   | Concrete Target                                    | Why It Matters                                                        |
| :----------------------- | :------------------------------------------------- | :-------------------------------------------------------------------- |
| **Widget Weight**        | `< 15 KB` gzipped initial loader                   | Protects host applications' Core Web Vitals (LCP, INP, TBT).          |
| **Memory Footprint**     | `< 350 MB` RAM idle (2 containers total)           | Runs reliably on a $5–$10/month VPS (2 vCPU, 2 GB RAM).               |
| **Inbox Responsiveness** | `< 50 ms` p95 API latency; `0 ms` perceived UI lag | Optimistic UI and keyboard-first triage keep agents in flow.          |
| **AI Cost Transparency** | `$0` platform markup (BYOK)                        | Resolves tickets at raw token cost (~$0.002–$0.01) vs. $0.99/outcome. |
| **Time to Self-Host**    | `< 3 minutes` via single `docker-compose.yml`      | Zero Redis/Elasticsearch setup required for single-node deployments.  |

---

## 2. System Architecture & Tech Stack

### 2.1 Technology Stack

-   **Runtime & Backend API:** **Bun + ElysiaJS + TypeScript** — Native `uWebSockets` support for high-concurrency WebSockets, minimal RAM overhead, and end-to-end type safety via Eden Treaty.
-   **Agent Dashboard & Public Help Center:** **TanStack Start (React + TypeScript + Tailwind CSS)** — SSR for fast, SEO-friendly Help Centers combined with SPA-speed client navigation and keyboard shortcuts for the agent inbox.
-   **Embeddable Web Widget (`@subiza/widget`):** **Preact + Vanilla TypeScript + Shadow DOM** — Strict CSS isolation from host websites; lazy-loads the chat bundle and WebSocket connection on interaction or proactive trigger.
-   **Database, Search, Vector & Job Queue:** **PostgreSQL 17+**
    -   **ORM:** Drizzle ORM (lightweight, SQL-first, zero runtime bloat).
    -   **Vector Search:** `pgvector` (HNSW indexing for semantic RAG).
    -   **Full-Text Search:** Native `tsvector` + `pg_trgm` (exact error codes, SKUs, and fuzzy matching).
    -   **Background Jobs:** `pg-boss` (durable job queues, retries, and cron schedules inside Postgres).
    -   **Realtime Fanout (Single Node):** Postgres `LISTEN/NOTIFY`.
-   **Storage Adapter:** Pluggable driver supporting **Local Disk** (default for quick self-hosting) and **S3-Compatible Storage** (Cloudflare R2, AWS S3, MinIO).
-   **Optional Horizontal Scale-Out Layer:** **Valkey / Redis** pub/sub adapter swapped in via an environment variable (`PUBSUB_DRIVER=valkey`) when running multiple Subiza app containers behind a load balancer.

### 2.2 Monorepo Structure (Bun Workspaces + Turborepo)

```text
subiza/
├── apps/
│   ├── server/                 # ElysiaJS REST API, WebSocket Gateway, AI/MCP Engine, pg-boss workers
│   ├── platform/                    # TanStack Start (Agent Inbox + SSR Public/Private Help Center)
│   └── widget/                 # <15 KB Shadow DOM Preact/TS launcher + lazy-loaded chat bundle
├── packages/
│   ├── db/                     # Drizzle schema, migrations, hybrid search SQL helpers
│   ├── ai/                     # Provider adapters (OpenAI, Anthropic, Gemini, Ollama) + MCP client
│   ├── channels/               # Email (SMTP/IMAP/Webhooks), WhatsApp Cloud API, Slack, Discord
│   ├── workflows/              # JSON/YAML DAG validator & execution engine
│   ├── shared/                 # Shared Zod/TypeBox schemas, event types, constants
│   └── sdk-mobile/             # React Native (Expo) lightweight SDK
├── deploy/
│   ├── docker-compose.yml      # Production 2-container stack (Subiza + Postgres 17)
│   ├── coolify/                # 1-click Coolify template
│   └── dokploy/                # 1-click Dokploy template
├── turbo.json                  # Workspace task graph, build cache orchestration, and strict env wiring
└── package.json
```

### 2.3 Deployment Topology

```text
                     ┌────────────────────────────────────────┐
                     │   Clients: Web Widget, Mobile SDK,     │
                     │   Email, WhatsApp, Slack, Agent UI     │
                     └───────────────────┬────────────────────┘
                                         │ HTTPS / WSS / Webhooks
                     ┌───────────────────▼────────────────────┐
                     │    subiza/server (Bun + ElysiaJS)      │
                     │  • REST + Eden API & WebSocket Hub     │
                     │  • SSR Web Dashboard & Help Center     │
                     │  • AI Agent, RAG & MCP Tool Runner     │
                     │  • In-Process pg-boss Worker           │
                     └───────────────────┬────────────────────┘
                                         │ TCP / Unix Socket
                     ┌───────────────────▼────────────────────┐
                     │     PostgreSQL 17 (pgvector image)     │
                     │  • Multi-Tenant Core Tables            │
                     │  • HNSW Vectors + tsvector Indexes     │
                     │  • pg-boss Queues & LISTEN/NOTIFY      │
                     └────────────────────────────────────────┘
```

---

## 3. Core Database Design (PostgreSQL 17+)

Every tenant-scoped table uses a composite primary or leading index on `workspace_id` so the exact same codebase serves single-company self-hosted instances and a multi-tenant Managed Cloud.

### 3.1 Core Entity Groups

1.  **Tenancy & Access:**
    -   `workspaces` (`id`, `slug`, `name`, `custom_domain`, `settings_json`, `ai_config_encrypted`, `hmac_secret_encrypted`)
    -   `users` (`id`, `email`, `password_hash`, `name`, `avatar_url`, `mfa_enabled`)
    -   `workspace_members` (`workspace_id`, `user_id`, `role` [`owner`, `admin`, `agent`, `viewer`], `status` [`online`, `away`, `offline`])
    -   `teams` & `team_members` (queue routing and round-robin assignment)

2.  **Channel-Agnostic Identity Resolution:**
    -   `contacts` (`id`, `workspace_id`, `name`, `primary_email`, `phone`, `locale`, `attributes_json`, `first_seen_at`, `last_seen_at`)
    -   `contact_identities` (`id`, `workspace_id`, `contact_id`, `provider` [`external_id`, `email`, `whatsapp`, `slack`, `anonymous_token`], `identifier`, `verified_at`)
    -   _Merge Strategy:_ When an anonymous widget visitor authenticates via HMAC-signed `external_id`, re-point their anonymous `conversations` and `contact_identities` inside a single SQL transaction and mark the old anonymous record merged.

3.  **Unified Append-Only Conversation Timeline:**
    -   `conversations` (`id`, `workspace_id`, `contact_id`, `channel`, `status` [`open`, `snoozed`, `pending_ai`, `resolved`], `priority`, `assignee_id`, `team_id`, `snoozed_until`, `sla_breach_at`, `last_event_at`, `metadata_json`)
    -   `timeline_events` (`id`, `workspace_id`, `conversation_id`, `actor_type` [`contact`, `agent`, `ai_agent`, `system`], `actor_id`, `event_type` [`message`, `internal_note`, `status_change`, `assignment`, `ai_trace`, `tool_approval_request`, `sla_breach`], `visibility` [`public`, `internal`], `body_markdown`, `attachments_json`, `channel_meta_json`, `created_at`)

4.  **Knowledge Base & Hybrid RAG:**
    -   `kb_collections` (`id`, `workspace_id`, `slug`, `title`, `visibility` [`public`, `private`], `locale`, `sort_order`)
    -   `kb_articles` (`id`, `workspace_id`, `collection_id`, `slug`, `title`, `content_markdown`, `status` [`draft`, `published`], `git_source_path`, `updated_at`)
    -   `kb_chunks` (`id`, `workspace_id`, `article_id`, `chunk_index`, `content_text`, `token_count`, `embedding vector(1536)`, `search_tsv tsvector GENERATED ALWAYS AS (...) STORED`)

5.  **Automation & Extensibility:**
    -   `workflows` (`id`, `workspace_id`, `name`, `trigger_type`, `definition_json`, `enabled`, `version`)
    -   `mcp_servers` (`id`, `workspace_id`, `name`, `transport` [`http_sse`, `streamable_http`], `endpoint_url`, `auth_headers_encrypted`, `tool_policies_json`)
    -   `live_card_endpoints` (`id`, `workspace_id`, `name`, `webhook_url`, `signing_secret_encrypted`, `timeout_ms`)

---

## 4. Detailed Subsystem Specifications

### 4.1 Featherweight Web Widget (`@subiza/widget`)

-   **Two-Stage Loading:**
    1.  **Boot Script (`loader.js`, `< 3 KB` gzipped):** Inline or async script that registers `window.Subiza(...)` queue calls, reads `workspaceId` + optional `userHash`, and mounts the floating launcher button inside an isolated Shadow DOM root.
    2.  **App Bundle (`chat.js`, `< 12 KB` gzipped):** Fetched dynamically only when the user clicks the launcher, has an unread proactive message, or invokes `Subiza('open')`.
-   **HMAC-SHA256 Identity Verification:**
    -   Host backend generates `userHash = HMAC_SHA256(workspace_hmac_secret, external_user_id)`.
    -   Subiza verifies the signature before restoring past conversations, preventing impersonation attacks.
-   **Offline & Reconnect Resilience:** Exponential backoff WebSocket reconnection with `last_seen_event_id` cursor catch-up so zero messages drop on flaky mobile networks.

### 4.2 Keyboard-First Agent Inbox

-   **Optimistic Local State:** TanStack Query + WebSocket delta patches update the conversation list and timeline immediately while syncing in the background.
-   **Core Keyboard Navigation:**
    -   `Cmd+K` / `Ctrl+K`: Global command palette (jump to contact, switch queue, run macro, trigger AI draft).
    -   `J` / `K`: Navigate conversation list.
    -   `E`: Resolve conversation.
    -   `H`: Snooze conversation (`1h`, `tomorrow morning`, `next week`, custom).
    -   `A`: Assign to agent/team.
    -   `R` / `N`: Focus public reply vs. internal note composer.
-   **Agent Presence & Collision Prevention:** Real-time "Viewing" and "Typing" indicators via ephemeral WebSocket heartbeats so two agents never send duplicate replies.

### 4.3 BYOK + MCP Agentic AI Engine

#### Hybrid Retrieval Pipeline (Reciprocal Rank Fusion)

Pure vector search misses exact product error codes, invoice IDs, and API flags. Subiza executes a single parallel PostgreSQL query combining `pgvector` cosine similarity and `tsvector` BM25/ts_rank, then merges rankings using Reciprocal Rank Fusion (RRF):

$$\text{RRF}(d) = \sum_{r \in R} \frac{1}{k + r(d)}$$

where $k = 60$ is the smoothing constant and $r(d)$ is the rank of chunk $d$ in retrieval list $r$ (semantic vector rank and lexical full-text rank). Top 5–8 chunks are returned in under 20 ms.

#### Multi-Model Cost Routing

Workspaces configure their own API keys (OpenAI, Anthropic, Google Gemini, OpenRouter, or self-hosted Ollama/vLLM) and assign models to three tiers:

1.  **Router / Classifier Tier (Ultra-cheap):** Language detection, intent tagging, sentiment analysis, and thread summaries.
2.  **Support Agent Tier (Fast frontier):** Customer-facing RAG responses and MCP tool calling.
3.  **Copilot / Escalation Tier (High-reasoning):** Complex troubleshooting drafts for human agents.

#### Grounded Execution & Human Approval Gates

-   **Structured Output Contract:** Every AI turn produces a validated JSON envelope: `{ reply_markdown, confidence, citations[], sentiment, escalate, escalation_reason }`.
-   **Automatic Handoff:** If $\text{confidence} < \tau$ (workspace-configurable threshold, default $\tau = 0.75$), negative sentiment spikes, or the customer asks for a human, Subiza transitions status to `open`, routes to the right team, and pins a 3-bullet AI summary as an internal note.
-   **MCP Tool Safety Policies:** Each tool discovered from a connected MCP server is tagged as:
    -   `auto_allow` (read-only: check order status, verify subscription tier),
    -   `require_approval` (mutating: issue refund, cancel plan, reset MFA — creates an inline Approve/Reject card inside the agent inbox before executing), or
    -   `disabled`.
-   **Full Traceability:** Every AI reply attaches a collapsible `ai_trace` event showing retrieved chunks, prompt token cost, latency, and MCP tool inputs/outputs.

### 4.4 Omnichannel Adapters

-   **Email (First-Class Citizen):**
    -   Inbound via webhook adapters (Resend, Postmark, Mailgun, SES) or self-hosted IMAP polling worker.
    -   Strict RFC 5322 threading using `Message-ID`, `In-Reply-To`, and `References` headers, plus HTML-to-clean-Markdown stripping of quoted reply chains and signatures.
    -   Outbound via workspace SMTP or transactional email APIs with custom domain DKIM/SPF support.
-   **WhatsApp Cloud API:** Official Meta webhook ingestion, media download to Subiza storage, 24-hour customer service window tracking, and approved template message triggers.
-   **Slack & Discord (B2B Shared Channels):** Map external customer Slack Connect channels or Discord support threads directly into Subiza conversations so engineers and support reps stay in one inbox.

### 4.5 Live Customer Context Cards

Instead of forcing engineering teams to continuously sync relational data into Subiza, workspaces register a signed webhook URL. When an agent opens a conversation, Subiza fires a cached `POST` request containing `{ contact_id, external_id, email }` (signed with HMAC) and renders returned declarative JSON blocks (key-value rows, status badges, links, and action buttons) in the right-hand sidebar.

---

## 5. Security, Privacy & Compliance Architecture

-   **Secrets at Rest:** All BYOK LLM keys, SMTP passwords, MCP auth headers, and HMAC secrets are encrypted with **AES-256-GCM** using a master `SUBIZA_ENCRYPTION_KEY` environment variable (supporting key rotation via key version prefixes).
-   **SSRF Protection:** Outbound calls to user-configured MCP servers, Live Card webhooks, and workflow HTTP actions validate resolved DNS IPs against private/loopback CIDR blocks (configurable allowlist for self-hosted internal networks).
-   **PII Scrubbing (Optional Toggle):** Regex + lightweight NER redaction layer strips credit card numbers, SSNs, and API keys before sending transcripts to external LLM providers.
-   **Authentication & RBAC:** Email/password (Argon2id), Magic Links, and OAuth/OIDC SSO (Enterprise/Team). Strict role checks enforced via ElysiaJS route guards.
-   **Audit Logging:** Immutable log of permission changes, API key updates, MCP tool approvals, and data exports (GDPR right-to-erasure endpoint included).

---

## 6. Phased Engineering Roadmap (16 Weeks)

### Phase 0: Foundation, Monorepo & DevEx (Weeks 1–2)

**Goal:** Bootable 2-container stack with auth, multi-tenancy, and automated CI checks.

-   Initialize Bun workspaces monorepo (`server`, `web`, `widget`, `db`, `shared`).
-   Configure PostgreSQL 17 (`pgvector/pgvector:pg17`) + Drizzle ORM migrations + `pg-boss` bootstrap.
-   Implement workspace creation, user authentication (Argon2id + secure HTTP-only sessions), and RBAC middleware.
-   Build baseline `docker-compose.yml` with health checks and memory limit assertions.
-   Set up GitHub Actions CI: TypeScript typecheck, Biome lint/format, `bun test`, and automated widget bundle-size gate (`< 15 KB` gzipped).

**Exit Criteria:** A developer can clone the repo, run `docker compose up`, sign up, and create a workspace in under 2 minutes.

---

### Phase 1: The Fast Core — MVP (Weeks 3–6)

**Goal:** Production-usable live chat + email help desk that feels noticeably faster than legacy tools.

-   **Week 3 (Realtime & Timeline):** Build ElysiaJS WebSocket gateway with channel auth, Postgres `LISTEN/NOTIFY` pub/sub bridge, conversation CRUD, and append-only `timeline_events` API.
-   **Week 4 (Subiza Widget):** Build `@subiza/widget` with Shadow DOM, two-stage lazy loading, HMAC-SHA256 verification, anonymous-to-authenticated contact merging, typing indicators, and file attachments.
-   **Week 5 (Agent Inbox):** Build TanStack Start inbox with optimistic updates, `Cmd+K` palette, keyboard shortcuts (`J/K/E/H/A/R/N`), internal notes, canned macros, and agent collision presence.
-   **Week 6 (Bi-Directional Email):** Implement inbound email parsing (webhook + IMAP poller), quoted-reply stripping, `In-Reply-To` threading, and outbound SMTP/Resend delivery.

**Exit Criteria:** Internal dogfooding ready. Teams can embed Subiza on a live site and handle web chat + email end-to-end.

---

### Phase 2: Help Center & BYOK + MCP AI Engine (Weeks 7–10)

**Goal:** Deliver a true Intercom Fin alternative at 1/100th the cost with superior agentic control.

-   **Week 7 (SSR Help Center):** Public & private collections/articles, Markdown/MDX editor, custom domain routing, SEO metadata, and GitHub repo webhook sync for docs-as-code teams.
-   **Week 8 (Ingestion & Hybrid RAG):** `pg-boss` worker for Markdown-aware chunking (heading preservation), BYOK embedding generation, HNSW index management, and RRF hybrid search endpoint.
-   **Week 9 (Autonomous AI Agent & Copilot):** Multi-provider LLM adapter (`packages/ai`), structured JSON output parser, confidence-based escalation + summary pinning, citation links, and in-inbox Agent Copilot (draft replies + summarize thread).
-   **Week 10 (MCP Tool Engine):** Streamable HTTP/SSE MCP client, workspace tool registry, `auto_allow` vs. `require_approval` policy engine, inbox human-approval cards, and `ai_trace` inspector UI.

**Exit Criteria:** Subiza autonomously resolves knowledge-base questions with cited sources, executes approved MCP actions, and hands off low-confidence conversations cleanly.

---

### Phase 3: Omnichannel, Live Cards & Workflows (Weeks 11–14)

**Goal:** Fit modern B2B and B2C operational workflows without external glue code.

-   **Week 11 (WhatsApp & Messaging Bridges):** Meta WhatsApp Cloud API integration (24h window + templates) and Slack/Discord shared-channel bridge.
-   **Week 12 (Live Customer Cards & Webhooks):** Declarative JSON sidebar card renderer, signed outbound webhook dispatcher (with retries and dead-letter logs), and REST API keys for custom integrations.
-   **Week 13 (Workflows & SLAs):** JSON/YAML DAG workflow engine (`trigger -> conditions -> actions`) for auto-tagging, round-robin routing, business hours, and SLA breach alerts—paired with a visual node editor and YAML export/import.
-   **Week 14 (Mobile SDK & Proactive Triggers):** Lightweight `@subiza/react-native` (Expo-compatible) SDK with push notification hooks, plus rule-based proactive widget messages (URL match, time-on-page, custom event).

**Exit Criteria:** Full feature parity for modern SaaS, fintech, and ecommerce teams migrating off Intercom or Chatwoot.

---

### Phase 4: Hardening, Benchmarks & Launch (Weeks 15–16)

**Goal:** Battle-test performance, simplify 1-click self-hosting, and ship v1.0.

-   **Load & Soak Testing:** Run `k6` load tests targeting 10,000 concurrent idle WebSocket connections + 200 messages/second on a single 2 vCPU / 2 GB RAM VPS; profile heap usage and tune Postgres connection pooling.
-   **Deployment Templates:** Finalize official Docker Hub images (`subiza/server`), Coolify/Dokploy/Railway/Fly.io templates, and automated migration scripts.
-   **Security Review:** Audit HMAC validation, tenant isolation queries (automated cross-tenant access tests), XSS sanitization in rendered Markdown/emails, and SSRF protections.
-   **Launch Assets:** Interactive live demo sandbox, migration importers (Intercom & Chatwoot JSON/API importers), documentation site powered by Subiza's own Help Center, and GitHub release.

---

## 7. Testing, Quality & Observability Strategy

| Layer                   | Tooling                              | Coverage Focus                                                                                                                                      |
| :---------------------- | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit & Domain Tests** | `bun test`                           | RRF ranking math, email header threading, HMAC signing, workflow DAG evaluation, PII redactor.                                                      |
| **Integration Tests**   | `bun test` + ephemeral Postgres      | Strict multi-tenant isolation (verifying Workspace A can never read Workspace B), contact identity merging, `pg-boss` retries.                      |
| **End-to-End Tests**    | Playwright                           | Widget embed inside a host test page (Shadow DOM isolation), real-time chat <-> inbox roundtrip, AI escalation & MCP approval flow.                 |
| **Bundle & Perf Gates** | CI Budgets + `k6`                    | Fail PR if `widget` exceeds `15 KB` gzipped or if p95 message ingestion exceeds `50 ms`.                                                            |
| **Observability**       | Structured JSON logs + OpenTelemetry | Built-in `/health` and `/metrics` (Prometheus-compatible) endpoints tracking active WebSockets, queue depth, LLM token spend, and resolution rates. |

---

## 8. Packaging, Self-Hosting & Scaling Path

### 8.1 Single-Node Production (`docker-compose.yml`)

-   **2 containers:** `subiza-app` (150–250 MB RAM) and `subiza-db` (`pgvector/pgvector:pg17`, 100–200 MB RAM at small scale).
-   **Zero-Config Defaults:** Local volume attachments, embedded `pg-boss` worker, Postgres `LISTEN/NOTIFY`, automatic migrations on startup (`AUTO_MIGRATE=true`).
-   **Backups:** Documented automated `pg_dump` cron sidecar to S3/R2.

### 8.2 Horizontal Scaling Path (High-Traffic Deployments)

When a workspace outgrows a single node (e.g., >10,000 concurrent sockets or heavy AI ingestion):

1.  Set `PUBSUB_DRIVER=valkey` and point to a Valkey/Redis instance for cross-node WebSocket fanout.
2.  Switch storage to `STORAGE_DRIVER=s3` (R2/S3/MinIO).
3.  Split container roles via `SUBIZA_ROLE=api,ws` and `SUBIZA_ROLE=worker` to scale API nodes and AI/webhook background workers independently behind a load balancer.

---

## 9. Open-Core Licensing & Commercialization

To maximize GitHub adoption while building a sustainable business:

-   **Open-Source Core (MIT or AGPLv3):**
    -   Full agent inbox, unlimited seats, `< 15 KB` widget, SSR Help Center, Email/WhatsApp/Slack channels, workflows, Live Customer Cards, and unlimited BYOK + MCP AI.
-   **Subiza Cloud (Managed SaaS — Predictable Flat Pricing):**
    -   **Starter:** Free (up to 2 seats, 500 conversations/month, BYOK AI).
    -   **Growth:** **$39/month flat** (up to 10 seats, unlimited conversations, custom domains, BYOK AI free or optional managed AI credits at near-cost e.g. $0.05/resolution).
    -   **Scale:** **$129/month flat** (unlimited seats, SSO, SLA rules, priority support, higher webhook/API quotas).
-   **Enterprise Self-Hosted License (`/ee` module):**
    -   SAML/OIDC SSO, SCIM provisioning, granular custom RBAC, immutable compliance audit exports, white-label widget branding removal, and commercial SLA support.

---

## 10. Key Technical Risks & Mitigations

| Risk                                                                                        | Impact                                                         | Mitigation                                                                                                                                                                    |
| :------------------------------------------------------------------------------------------ | :------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Email threading edge cases** (Outlook/Apple Mail stripping headers, massive HTML threads) | Broken conversations or unreadable agent views                 | Implement multi-heuristic threading (`In-Reply-To` -> `References` -> reply-to token `reply+<conv_id>@...`) and rigorous HTML sanitization + reply-quote parsing test suites. |
| **LLM hallucination or prompt injection** via malicious customer chat messages              | Wrong refunds, leaked internal prompts, or bad answers         | Strict system/user role separation, mandatory grounded citations, confidence thresholds, and non-bypassable `require_approval` policies for all mutating MCP tools.           |
| **Host website CSP / CSS conflicts** breaking the widget                                    | Broken support button on customer sites                        | Render exclusively in a closed/open Shadow DOM, zero `eval()` or unsafe inline styles, and provide strict Content Security Policy (CSP) documentation.                        |
| **Multi-tenant data leaks** in shared Cloud instances                                       | Critical security failure                                      | Enforce `workspace_id` via scoped Drizzle query helpers + PostgreSQL Row-Level Security (RLS) policies + automated cross-tenant integration tests in CI.                      |
| **AI embedding lock-in** when users switch BYOK providers                                   | Broken RAG when switching from OpenAI (1536d) to Gemini (768d) | Store `embedding_model` and `embedding_dim` metadata per workspace and trigger an automatic background `pg-boss` re-indexing job whenever the embedding model changes.        |
