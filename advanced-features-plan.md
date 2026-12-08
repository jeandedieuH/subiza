# Subiza — Advanced Features & Chatwoot Parity Plan (`M8`–`M14`)

**Document Status:** Approved Architecture & Implementation Blueprint  
**Continues:** [main-development-plan.md](./main-development-plan.md) (`M0`–`M7`)  
**Core Thesis:** Close all high-value functional gaps with Chatwoot Cloud across Inbox Operations, CRM & Companies, Core Omnichannel Messaging, Next-Gen AI, Self-Service Help Center & Widget, Dimensional Analytics, Dashboard i18n, `/ee` Enterprise Governance/Billing, and a Native Expo Agent App—while strictly preserving Subiza's `< 15 KB` core widget, `< 350 MB` single-node idle RAM, Postgres-unified data plane, and `/ee` isolation boundary.

---

## 1. Executive Summary & Scope Boundaries

### 1.1 Strategic Objective

Subiza `M0`–`M7` established a fast, self-hostable core with a `< 15 KB` Shadow DOM widget, Postgres RLS multi-tenancy, hybrid RAG (`halfvec` + `tsvector`), 7-provider BYOK + Managed AI Gateway, native MCP tool execution with human-in-the-loop approvals, YAML GitOps workflows, and Slack/Discord/GitHub/Linear connectors.

`M8`–`M14` elevate Subiza from an engineering-first v1.0 core into a complete omnichannel customer operations platform that matches or exceeds Chatwoot Cloud on daily support workflows, CRM depth, semantic AI intelligence, self-service Help Center ergonomics, executive reporting, enterprise compliance (`/ee`), and mobile agent productivity.

### 1.2 Non-Negotiable Engineering Budgets (Carried Forward)

Every `M8`–`M14` feature MUST obey the budgets defined in [main-development-plan.md](./main-development-plan.md):

| Pillar                        | Concrete Budget / Invariant                                              | Enforcement Mechanism                                                                                               |
| :---------------------------- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| **Core Web Widget Weight**    | `< 15 KB` gzipped core (`loader.js < 3 KB` + `chat.js < 12 KB`)          | `bun run check:widget-size` CI gate; new widget UI moves to lazy chunks (`prechat.js`, `help.js`, `interactive.js`) |
| **Single-Node RAM Footprint** | `< 350 MB` idle RAM across 2 containers (`subiza-app` + `pgvector:pg17`) | Zero ClickHouse/Redis/Elasticsearch required for single-node; CI Docker stats gate                                  |
| **API & Inbox Latency**       | `< 50 ms` p95 ingestion; `0 ms` perceived triage lag                     | Keyset/indexed queries, Postgres dimensional rollups, optimistic TanStack Query mutations                           |
| **Hybrid RAG & SSR TTFB**     | `< 20 ms` p95 RRF retrieval; `< 15 ms` cached Help Center SSR TTFB       | Portal-scoped HNSW + `tsvector`, LRU/ETag HTML cache invalidated via Postgres `LISTEN/NOTIFY` / Valkey              |
| **Tenant Isolation (RLS)**    | Zero cross-tenant leaks across all new tables                            | `FORCE ROW LEVEL SECURITY` + `withWorkspace()` on every new tenant table; `bun run test:rls`                        |
| **OSS `/ee` Boundary**        | Apache-2.0 core builds and boots with `ee/` absent                       | Dynamic license-gated loader in `apps/server/src/libs/ee-loader.ts`; `ee-isolation.test.ts`                         |

### 1.3 Deliberate Exclusions & Deferred Scope

To keep the platform focused and avoid bloat, the following Chatwoot Cloud features are **explicitly excluded** from `M8`–`M14` (and remain out of scope unless scheduled in a future addendum):

| Excluded Feature Area                                                                                                                                                      | Rationale / Subiza Alternative                                                                                                                                                                                |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **WhatsApp Pro & Broadcast Campaigns** (Meta Embedded Signup, BSUIDs/Usernames, Coexistence, In-Composer Template Picker, WhatsApp CSAT, One-Off WhatsApp & SMS Campaigns) | Retain Subiza's existing WhatsApp Cloud API adapter (`packages/channels/src/whatsapp/`) and Proactive Widget Triggers as-is.                                                                                  |
| **TikTok Business DMs, LINE, X (Twitter)**                                                                                                                                 | Low ROI for initial target teams; modular `packages/channels` adapter interface allows adding later without schema rewrites.                                                                                  |
| **Live Voice Calling & In-Chat WebRTC Video** (Twilio Voice, WhatsApp Calling, Cloudflare RealtimeKit / Dyte)                                                              | Avoids heavy SIP/WebRTC media state and telephony compliance overhead; retain async widget voice notes (`apps/widget/src/voice.ts`).                                                                          |
| **No-Code HTTP Custom Tools, Plain-English Scenarios & Tenant AI Playground**                                                                                              | Subiza standardizes on **MCP Servers + Zod Guardrails** (`packages/ai/src/guardrails.ts`) and deterministic YAML/Visual Workflows (`packages/workflows`), keeping the interactive playground in `apps/admin`. |
| **Support CLI for Coding Agents & Subiza MCP Server**                                                                                                                      | `@subiza/cli` remains focused on self-hosting ops and GitOps (`docs push`, `workflows sync`, `import`).                                                                                                       |
| **Native Stripe/Shopify Sidebar Connectors, Embedded Iframe Dashboard Apps & LeadSquared**                                                                                 | Customer billing/order panels are delivered cleanly via **Live Customer Cards** (`apps/server/src/modules/developer/`) and **MCP Servers** without unsafe third-party iframes.                                |
| **Legacy Bot Connectors (Dialogflow / Rasa)**                                                                                                                              | Replaced by Subiza's multi-provider LLM Router + Support Agent + Workflows + Webhooks.                                                                                                                        |
| **Paid Context.dev Enrichment**                                                                                                                                            | Replaced by an open webhook/MCP enrichment seam (`company.created`, `contact.created`) so workspaces attach any provider they choose.                                                                         |
| **Inbound IP Allowlisting & SIEM Audit Export**                                                                                                                            | Deferred past `M14`; standard workspace/platform `audit_logs` remain available via UI and API.                                                                                                                |

---

## 2. New Architectural Decision Records (`ADR-013`–`ADR-021`)

| ADR         | Decision                                                                                 | Rationale                                                                                                                                                                                                                                                                                                                                                                                                                    |
| :---------- | :--------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ADR-013** | **Postgres-Backed Agent Notification Center + VAPID Web Push + PWA**                     | Stores per-agent notifications, unread thread watermarks, preferences, and Web Push subscriptions in Postgres (`agent_notifications`, `agent_push_subscriptions`) with zero extra daemon. Delivers desktop push, audio chimes, email alerts, and installable PWA offline shell in `apps/platform`.                                                                                                                           |
| **ADR-014** | **Atomic Capacity- & Presence-Aware Assignment Policies v2**                             | Replaces stateless workflow-only routing with transaction-safe Postgres allocation (`FOR UPDATE SKIP LOCKED` / workspace advisory lock) honoring `workspace_members.presence_status`, `max_concurrent_chats`, `assignment_policies`, and queue ordering (`earliest_created` / `longest_waiting`).                                                                                                                            |
| **ADR-015** | **First-Class B2B Companies, Contact Notes, Segments & Typed Custom Attributes**         | Adds `companies`, `contact_notes`, `custom_attribute_definitions`, and `saved_segments` as RLS-protected Postgres tables. Keeps `contacts.attributes_json` & `conversations.metadata_json` validated on write against `custom_attribute_definitions` while emitting `contact.created` / `company.created` webhooks for external enrichment.                                                                                  |
| **ADR-016** | **Modular Core Messaging Channels + Unified Quoted Replies & Read Receipts**             | Extends `packages/channels` with normalized adapters for Meta (Instagram DMs + Facebook Messenger), Telegram Bot API, Twilio SMS, Gmail/Microsoft 365 OAuth2 email (`access_token`/`refresh_token` AES-256-GCM encrypted), Email Continuity, and a Bidirectional API Channel—mapping replies (`reply_to_event_id`) and delivery states (`delivery_status`) onto `timeline_events`.                                           |
| **ADR-017** | **Multi-Assistant AI, Burst Coalescing, Conversational Copilot & Semantic Intelligence** | Generalizes `ai_agents` from 1-per-workspace to N-per-workspace bound via `ai_agent_channel_bindings` with audience/schedule rules. Adds `pg-boss` debounce for burst coalescing, conversational Copilot threads (`copilot_threads`), inline editor transforms, two-way translation, STT voice transcription, plain-English `ai_monitors`, workflow `ai_detects` triage, `ai_memory` contact notes, and `ai_kb_suggestions`. |
| **ADR-018** | **Lazy-Chunked Widget Self-Service (`prechat.js`, `help.js`, `interactive.js`)**         | Keeps `loader.js` + `chat.js` strictly under `15 KB` gzipped by dynamically importing pre-chat intake, in-widget Help Center search, and interactive Cards/Options/Forms only when enabled in workspace branding/init config or triggered by an interactive message.                                                                                                                                                         |
| **ADR-019** | **Multi-Portal, Multi-Locale SSR Help Center with TipTap Block Editor**                  | Introduces `kb_portals` (1-to-many per workspace) with per-portal custom domains, SEO `noindex`, locale fallbacks, and TipTap block editing (tables, slash commands, resized images, direct MP4 uploads up to 40 MB) stored as canonical Markdown + sanitized HTML cache so `.md`, `llms.txt`, and `< 15 ms` cached SSR remain intact.                                                                                       |
| **ADR-020** | **Dimensional Postgres Analytics Rollups & Lingui v5 Dashboard i18n/RTL**                | Adds `analytics_dimension_hourly` and `analytics_dimension_daily` (`dimension_type` + `dimension_key`) plus live WebSocket snapshots so Agent/Team/Channel/Label/AI/SLA/CSAT reports stay `< 30 ms` without ClickHouse. Adopts **Lingui v5** (`@lingui/react` + `@lingui/vite-plugin`) for `apps/platform` with `.po` catalogs, ICU pluralization, and logical Tailwind CSS for seamless RTL.                                |
| **ADR-021** | **`/ee` Commercial Governance/Billing & Expo Native Agent App (`apps/mobile-agent`)**    | Implements SAML/OIDC SSO (Better Auth SSO plugin), `custom_roles` (enforced in REST, WS, and search SQL), and Stripe Cloud seat/AI-credit billing strictly inside `ee/` via `ee-loader.ts`. Adds `apps/mobile-agent` using **Expo + Expo Router + Uniwind** connecting to both Subiza Cloud and arbitrary self-hosted URLs.                                                                                                  |

---

## 3. Phased Dependency Graph (`M8`–`M14`)

```mermaid
flowchart LR
  M7["M7: v1.0 Baseline (Current)"] --> M8["M8: Inbox Ops, Notifications, Routing v2 & 2FA UI"]
  M8 --> M9["M9: Contacts CRM, Companies & Custom Attributes"]
  M8 --> M10["M10: Omnichannel Core, Email OAuth, API Channel & Integrations UX"]
  M8 --> M11["M11: Next-Gen AI, Copilot, Monitors & Triage"]
  M9 --> M11
  M10 --> M11
  M9 --> M12["M12: Widget Self-Service & Multi-Portal Help Center"]
  M11 --> M12
  M8 --> M13["M13: Dimensional Analytics, Lingui i18n & /ee (SSO, RBAC, Billing)"]
  M9 --> M13
  M11 --> M13
  M12 --> M13
  M8 --> M14["M14: Native Expo Mobile Agent App"]
  M9 --> M14
  M10 --> M14
```

---

## 4. Database Schema Additions (`packages/db/src/schema/`)

All new tenant-scoped tables include `workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE`, UUIDv7 primary keys (`generateUuidV7`), leading `workspace_id` indexes, and `ENABLE` + `FORCE ROW LEVEL SECURITY` policies matching `0001_rls_and_roles.sql`.

### 4.1 New Tables by Milestone

| Milestone | Schema File                                          | New Tables & Core Columns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :-------- | :--------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`M8`**  | `notifications.ts`                                   | **`agent_notifications`** (`id`, `workspace_id`, `user_id`, `conversation_id`, `timeline_event_id`, `kind` [`mention` \| `assigned` \| `new_message` \| `sla_warning` \| `sla_breach` \| `mcp_approval`], `title`, `body_preview`, `read_at`, `created_at`)<br>**`agent_notification_preferences`** (`id`, `workspace_id`, `user_id`, `desktop_enabled`, `sound_enabled`, `email_digest_mode`, `subscribed_events_json`)<br>**`agent_push_subscriptions`** (`id`, `workspace_id`, `user_id`, `kind` [`web_push` \| `expo`], `endpoint_or_token`, `p256dh`, `auth_secret`, `device_name`, `last_seen_at`)<br>**`conversation_read_states`** (`workspace_id`, `conversation_id`, `user_id`, `last_read_seq`, `updated_at`)                                                                                                                                                                                                                                        |
| **`M8`**  | `automation.ts`                                      | **`assignment_policies`** (`id`, `workspace_id`, `name`, `target_type` [`team` \| `channel` \| `workspace`], `target_id`, `distribution_mode` [`round_robin` \| `balanced`], `queue_priority` [`earliest_created` \| `longest_waiting`], `respect_presence`, `respect_capacity`, `fair_assign_window_minutes`, `fair_assign_cap`, `last_assigned_user_id`, `enabled`)<br>**`workspace_labels`** (`id`, `workspace_id`, `slug`, `title`, `description`, `color_hex`, `show_in_sidebar`)<br>**`saved_views`** (`id`, `workspace_id`, `owner_user_id`, `visibility` [`personal` \| `workspace`], `name`, `filters_json`, `sort_by`, `sort_dir`)                                                                                                                                                                                                                                                                                                                    |
| **`M9`**  | `contacts.ts`                                        | **`companies`** (`id`, `workspace_id`, `name`, `domain`, `description`, `logo_url`, `attributes_json`, `created_at`, `updated_at`)<br>**`contact_notes`** (`id`, `workspace_id`, `contact_id`, `author_user_id`, `source` [`agent` \| `ai_memory` \| `import`], `body_markdown`, `created_at`, `updated_at`)<br>**`custom_attribute_definitions`** (`id`, `workspace_id`, `scope` [`contact` \| `conversation` \| `company`], `key`, `display_name`, `data_type` [`text` \| `number` \| `date` \| `boolean` \| `list` \| `link`], `options_json`, `description`, `required`)<br>**`saved_segments`** (`id`, `workspace_id`, `name`, `scope` [`contact` \| `company`], `filters_json`, `created_by_user_id`)                                                                                                                                                                                                                                                     |
| **`M11`** | `ai.ts`                                              | **`ai_agent_channel_bindings`** (`id`, `workspace_id`, `ai_agent_id`, `channel_connection_id`, `channel_type`, `audience_rules_json`, `schedule_json`, `priority`)<br>**`copilot_threads`** (`id`, `workspace_id`, `conversation_id`, `user_id`, `ai_agent_id`, `created_at`, `updated_at`)<br>**`copilot_messages`** (`id`, `workspace_id`, `thread_id`, `role` [`user` \| `assistant`], `content_markdown`, `steps_json`, `citations_json`, `suggested_reply_markdown`, `created_at`)<br>**`ai_monitors`** (`id`, `workspace_id`, `name`, `description_prompt`, `exclude_prompt`, `enabled`, `last_backfilled_at`)<br>**`ai_monitor_matches`** (`id`, `workspace_id`, `monitor_id`, `conversation_id`, `matched_at`, `confidence`, `rationale`)<br>**`ai_kb_suggestions`** (`id`, `workspace_id`, `ai_agent_id`, `source_conversation_id`, `question`, `proposed_answer_markdown`, `status` [`pending` \| `approved` \| `dismissed`], `published_article_id`) |
| **`M12`** | `knowledge.ts`                                       | **`kb_portals`** (`id`, `workspace_id`, `slug`, `name`, `custom_domain`, `logo_url`, `favicon_url`, `brand_color`, `default_locale`, `supported_locales_text[]`, `draft_locales_text[]`, `noindex`, `ssl_status`, `dns_verified_at`)<br>**`kb_article_feedback`** (`id`, `workspace_id`, `article_id`, `helpful`, `comment`, `visitor_hash`, `created_at`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **`M13`** | `analytics.ts`                                       | **`analytics_dimension_hourly`** & **`analytics_dimension_daily`** (`id`, `workspace_id`, `bucket_at`, `dimension_type` [`agent` \| `team` \| `channel` \| `label` \| `ai_assistant` \| `sla_policy`], `dimension_key`, `conversations_opened`, `conversations_resolved`, `reopened_count`, `frt_cal_sum_ms`, `frt_biz_sum_ms`, `frt_count`, `res_cal_sum_ms`, `res_biz_sum_ms`, `res_count`, `sla_met_count`, `sla_breach_count`, `ai_resolved_count`, `ai_handed_off_count`, `csat_sum`, `csat_count`)                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **`M13`** | `ee.ts` (loaded/migrated via `/ee` or gated columns) | **`custom_roles`** (`id`, `workspace_id`, `name`, `description`, `permissions_json` `{conversationScope, allowedChannelIds, contactsAccess, reportsAccess, kbAccess, settingsAccess}`)<br>**`sso_providers`** (`id`, `workspace_id`, `provider_type` [`saml` \| `oidc`], `domain`, `issuer`, `metadata_xml_or_url`, `client_id`, `client_secret_encrypted`, `enabled`)<br>**`workspace_subscriptions`** (`id`, `workspace_id`, `stripe_customer_id`, `stripe_subscription_id`, `plan_tier`, `seat_limit`, `ai_credit_balance`, `current_period_end`, `status`)<br>**`ai_credit_ledger`** (`id`, `workspace_id`, `delta`, `reason` [`monthly_grant` \| `topup` \| `usage`], `stripe_invoice_id`, `created_at`)                                                                                                                                                                                                                                                   |

### 4.2 Alterations to Existing Tables

| Existing Table      | New / Updated Columns                                                                                                                                                                                     | Purpose                                                                                                                |
| :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| `workspaces`        | `business_hours_json`, `ooo_enabled`, `ooo_message_markdown`, `auto_resolve_minutes`, `white_label_hide_powered_by`, `logo_url`, `prechat_config_json`                                                    | Workspace-wide business hours/OOO (`M8`), auto-resolve (`M8`), branding & pre-chat forms (`M12`)                       |
| `workspace_members` | `custom_role_id` (nullable FK -> `custom_roles.id`)                                                                                                                                                       | Custom RBAC overrides (`M13`)                                                                                          |
| `contacts`          | `company_id` (nullable FK -> `companies.id`), `blocked_at`, `blocked_reason`, `avatar_url`, `location`, `social_profiles_json`                                                                            | B2B Companies, Contact Blocking, CRM metadata (`M9`)                                                                   |
| `conversations`     | `reopened_count`, `last_customer_message_at`, `last_agent_message_at`, `snooze_wake_reason`, `ai_handoff_reason`                                                                                          | Reopen reporting (`M13`), auto-resolve & snooze wake (`M8`), AI handoff analytics (`M11`)                              |
| `timeline_events`   | `reply_to_event_id`, `delivery_status` [`sent` \| `delivered` \| `read` \| `failed`], `delivered_at`, `read_at`, `translations_json`, `transcript_text`, `interactive_payload_json`                       | Quoted replies & read receipts (`M10`), auto-translate & audio transcription (`M11`), interactive widget cards (`M12`) |
| `ai_agents`         | `inactivity_mode` [`review_and_decide` \| `always_resolve` \| `wait`], `inactivity_minutes`, `closing_message_markdown`, `burst_debounce_ms`, `memory_enabled`, `faq_mining_enabled`, `include_citations` | Multi-assistant behavior, burst coalescing, memories & FAQ mining (`M11`)                                              |
| `kb_collections`    | `portal_id`, `icon_name`                                                                                                                                                                                  | Multi-portal scoping & category icons (`M12`)                                                                          |
| `kb_articles`       | `portal_id`, `translation_group_id`, `noindex`, `view_count`, `helpful_count`, `unhelpful_count`, `status` (`draft` \| `published` \| `archived`)                                                         | Multi-portal, translation linking, SEO `noindex`, feedback & archive (`M12`)                                           |

---

## 5. Detailed Milestone Roadmap (`M8`–`M14`)

### `M8` — Inbox Operations, Agent Notification Center, Routing v2, PWA & Quick-Win Completions

- **Prerequisites:** `M7`.
- **Goal:** Eliminate all partial/half-wired inbox behaviors and deliver team-grade routing, real-time agent notifications, PWA push, and 2FA UI.
- **Deliverables:**
  1. **Database & Shared (`packages/db`, `packages/shared`):**
     - Migration `0012_inbox_operations_notifications.sql` creating `agent_notifications`, `agent_notification_preferences`, `agent_push_subscriptions`, `conversation_read_states`, `assignment_policies`, `workspace_labels`, `saved_views`, plus `workspaces` (`business_hours_json`, `ooo_enabled`, `ooo_message_markdown`, `auto_resolve_minutes`) and `conversations` (`last_customer_message_at`, `last_agent_message_at`).
     - Extend `packages/shared/src/ids.ts` with `notification`, `assignmentPolicy`, `label`, `savedView`.
  2. **Backend (`apps/server/src/modules/`):**
     - **Notification Module (`modules/notifications/`):** `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET/PUT /notifications/preferences`, `POST/DELETE /notifications/push-subscriptions` (VAPID Web Push via Web Crypto `ECDH` + `AES-128-GCM`, zero heavy deps), `GET /inbox/unread-counts` + `Participating` view filter.
     - **Real `@mentions` & Alerts:** Parse `@[userId]` tokens inside `createAgentTimelineEvent` (`modules/conversations/service.ts`), persist `agent_notifications`, push over `/ws/agent` (`notification.created`), fire VAPID Web Push, and dispatch optional email alerts via `apps/server/src/emails/`.
     - **Assignment Policies v2 (`packages/workflows/src/assignment.ts` + `modules/automation/`):** CRUD for `/assignment-policies`. Transactionally lock candidate `workspace_members` rows (`FOR UPDATE`), filter by `presenceStatus === 'online'` (when `respectPresence`) and active open count `< maxConcurrentChats` (when `respectCapacity`), order queue by `earliest_created` or `longest_waiting`, and distribute via `round_robin` (cursor) or `balanced` (lowest active open load). Trigger automatically on manual team assignment as well as workflow `assign_team`.
     - **Background Workers (`pg-boss`):**
       - `automation.snooze-wake` (60s cron): reopens conversations where `status = 'snoozed'` AND `snoozed_until <= now()`, logs `status_change` timeline event, notifies assignee.
       - `automation.auto-resolve` (5m cron): resolves idle open conversations exceeding `workspaces.auto_resolve_minutes` since `last_customer_message_at` (when agent replied last) with optional closing note + CSAT dispatch.
     - **Business Hours & Out-of-Office:** Update `PATCH /workspaces/:workspaceId` for workspace `businessHours` and OOO message; emit OOO reply on new customer conversation outside business hours **unless** an autonomous AI agent handles the inbox.
     - **Bulk Operations, Labels, Views & Transcripts:** `POST /conversations/bulk` (status, assignee, team, priority, add/remove labels), `GET/POST/PATCH/DELETE /labels`, `GET/POST/PATCH/DELETE /saved-views`, `POST /conversations/:id/transcript` (emails HTML/Markdown thread transcript).
  3. **Frontend (`apps/platform`):**
     - **Notification Center & PWA:** Header bell popover + `/notifications` feed, `Participating` view + unread count badges in `secondary-sidebar.tsx` & `conversation-list.tsx`, browser `Notification` API + configurable Web Audio chime, `manifest.webmanifest` + Service Worker (`public/sw.js`) for Web Push and offline app shell.
     - **Bulk & Filter UX:** Multi-select checkboxes + floating bulk-action bar in `conversation-list.tsx`; multi-predicate Filter Builder modal + Saved Views list in sidebar; Managed Labels CRUD in `/settings` + colored label pills in `contact-inspector.tsx`.
     - **Composer & Settings Polish:**
       - `tiptap-composer.tsx`: `#` macro runner (invoking `POST /macros/:id/run` with full actions), `{{` Liquid variable autocomplete, `:` emoji picker, and structured `@[userId]` mention chips; "Send Transcript" button in `timeline-pane.tsx`.
       - `workflows-panel.tsx`: Complete Macro Action Builder UI (`actionsJson`) + SLA Policy Create/Edit modal + Assignment Policies & Business Hours/OOO configuration tabs.
       - **Self-Serve 2FA UI:** Profile Security modal/page (`/settings/security`) for QR TOTP enrollment, verification, and 10 backup codes + `twoFactorRedirect` challenge form inside `login-form.tsx`.
- **Exit Criteria:**
  - Integration tests prove `maxConcurrentChats` and `presenceStatus` prevent over-assignment under concurrent `POST` bursts; snoozed threads reopen within 60s of expiry; bulk action updates 50 conversations in `< 150 ms`; 2FA enrollment + TOTP login gate passes Playwright E2E; Web Push VAPID payload test passes.

---

### `M9` — Full Contacts CRM, B2B Companies & Typed Custom Attributes

- **Prerequisites:** `M8`.
- **Goal:** Transform contacts from a passive sidebar card into a full B2B/B2C CRM with Companies, Segments, CSV import/export, Notes, Merging, Blocking, and Custom Attributes.
- **Deliverables:**
  1. **Database & Shared (`packages/db`, `packages/shared`):**
     - Migration `0013_m9_crm_companies_attributes.sql` creating `companies`, `contact_notes`, `custom_attribute_definitions`, `saved_segments` + new `contacts` columns (`company_id`, `blocked_at`, `blocked_reason`, `avatar_url`, `location`, `social_profiles_json`).
     - Add `company`, `contactNote`, `customAttribute`, `savedSegment` ID prefixes and Zod schemas.
  2. **Backend (`apps/server/src/modules/contacts/`, `modules/companies/`):**
     - **Contacts CRUD & Lifecycle:** `POST /contacts`, `PATCH /contacts/:id`, `DELETE /contacts/:id`, `POST /contacts/:id/block`, `POST /contacts/:id/unblock`, `GET /contacts/:id/conversations` (cross-channel history), `POST /contacts/merge` (exposes existing `mergeContactsTransactional` for manual agent merges), `GET/POST/DELETE /contacts/:id/notes`.
     - **Companies CRUD:** `GET/POST/PATCH/DELETE /companies`, `GET /companies/:id` (with linked contacts, aggregate conversations, notes), domain-matching helper (`example.com` auto-associates email contacts on opt-in), and outbound webhook events (`contact.created`, `company.created`) for external enrichment workflows/MCP.
     - **Typed Custom Attributes:** `GET/POST/PATCH/DELETE /custom-attributes` enforcing type validation (`text`, `number`, `date`, `boolean`, `list`, `link`) whenever contact/company/conversation attributes are mutated via REST, Widget `identify()`, or Workflows.
     - **Saved Segments & CSV:** `GET/POST/PATCH/DELETE /segments` translating segment filter ASTs into parameterized Drizzle `WHERE` clauses (`jsonb` + standard columns); `POST /contacts/import` (`pg-boss` streaming CSV parser with column mapping + deduplication by email/phone/`external_id`) and `GET /contacts/export` (streaming RFC 4180 CSV).
     - **Inbound Spam Block Enforcement:** Reject/drop inbound widget, email, and social messages from contacts with `blocked_at IS NOT NULL`.
  3. **Frontend (`apps/platform`):**
     - New navigation domain & routes: `/contacts` (searchable directory, Segments sidebar, CSV Import wizard, CSV Export, Bulk Select + Merge Contacts modal) and `/contacts/$contactId` + `/companies` and `/companies/$companyId`.
     - **Upgraded `contact-inspector.tsx`:** Inline contact/company attribute editor driven by `custom_attribute_definitions`, persistent **Contact Notes** tab, **Previous Conversations** timeline list, **Block Contact** action, and Company badge/link.
     - Settings tab for **Custom Attributes** schema management.
- **Exit Criteria:**
  - RLS integration tests verify tenant isolation on `companies`, `contact_notes`, `saved_segments`, `custom_attribute_definitions`; CSV import of 5,000 contacts completes asynchronously via `pg-boss` without blocking HTTP; manual contact merge preserves sequence invariants without deadlocks; blocked contacts are rejected at widget & webhook ingestion.

---

### `M10` — Omnichannel Core Expansion, Email OAuth, API Channel & Integrations/API Polish

- **Prerequisites:** `M8`.
- **Goal:** Add high-demand social/SMS/email-OAuth/API channels, cross-channel quoted replies & read receipts, OAuth-based engineering integration UX, and full Public/Client REST API parity.
- **Deliverables:**
  1. **Database & Shared (`packages/db`, `packages/shared`):**
     - Migration `0014_m10_channels_quoted_receipts.sql`: extend `channel_connections.provider` for `instagram`, `facebook_messenger`, `telegram`, `twilio_sms`, `email_oauth_gmail`, `email_oauth_microsoft`, `api_channel`; add `timeline_events` columns (`reply_to_event_id`, `delivery_status`, `delivered_at`, `read_at`) and `conversations` `channel` enum values.
  2. **Channel Adapters (`packages/channels/src/`):**
     - **Meta Adapter (`meta/`):** Shared Meta Graph API client with `X-Hub-Signature-256` verification supporting **Instagram Business DMs** (text, media, story replies, story mentions) and **Facebook Messenger** (Page OAuth, messaging webhooks, attachments, read receipts).
     - **Telegram Adapter (`telegram/`):** BotFather token registration + automatic `setWebhook` secret token validation, inbound/outbound media, and `reply_to_message_id` quoted-reply mapping.
     - **Twilio SMS Adapter (`sms/`):** Twilio signature verification (`X-Twilio-Signature`), inbound/outbound SMS + status callbacks (`sent` -> `delivered` -> `failed`).
     - **Email OAuth2 (`email/oauth.ts`):** Google Workspace (Gmail IMAP/SMTP XOAUTH2 or Gmail API) and Microsoft 365 Entra ID (Graph/IMAP XOAUTH2) with encrypted refresh token rotation.
     - **Email Continuity Worker (`email/continuity.ts`):** When an agent replies to a web-widget conversation whose visitor has disconnected from `/ws/widget` for `> N` minutes (configurable, e.g., 2 min) and `contact.primaryEmail` is present, send a threaded support email with `reply+<conv>.<hmac>@` so the customer's email reply resumes the exact widget thread.
     - **Generic Bidirectional API Channel (`api-channel/`):** Workspace-created API channel connections with HMAC-signed outbound event callbacks + `POST /api/v1/public/workspaces/:id/conversations` creation & inbound message webhook.
  3. **Quoted Replies & Read Receipts (`apps/server`, `apps/platform`, `apps/widget`):**
     - Persist `reply_to_event_id` across widget, Telegram, Slack, and platform composer; render quoted message bubble in `timeline-pane.tsx` and `message-item.ts`.
     - Update `delivery_status` (`sent`, `delivered`, `read`) from channel status webhooks and WebSocket `message.read` frames; show compact status checks in timeline.
  4. **Slack, Linear & GitHub UX Polish (`apps/server`, `apps/platform`):**
     - Replace raw JSON config forms in `integrations-panel.tsx` with 1-click **OAuth2 connect flows** for Slack, Linear, and GitHub App.
     - Add Slack workspace **channel picker** + **Alerts-Only mode** toggle (post alerts without echoing every agent reply).
     - Add inline **Create / Search / Link Issue** popover directly inside `timeline-pane.tsx` conversation header for Linear and GitHub.
  5. **Complete Public REST API & Headless Client API (`apps/server/src/modules/developer/`):**
     - Expose API-key authenticated endpoints under `/api/v1/public/workspaces/:workspaceId/*` for every declared scope in `constants.ts`: `contacts` CRUD, `companies` CRUD, `conversations` create/update/list/messages, `teams`, `labels`, `knowledge`, `analytics`, `webhooks`, `workflows`, `gdpr`.
     - Add documented headless **Client API** (`/api/v1/client/*`) for building bespoke customer widgets/mobile UIs using HMAC contact tokens.
- **Exit Criteria:**
  - Signature-verified webhook + outbound echo unit/integration tests pass for Instagram, Messenger, Telegram, Twilio SMS, Email Continuity, and API Channel; OAuth token refresh handles concurrent requests safely; OpenAPI spec at `/docs` validates all new public endpoints.

---

### `M11` — Next-Gen AI: Multi-Assistant, Conversational Copilot, Editor AI & Semantic Intelligence

- **Prerequisites:** `M8`, `M9`, `M10`.
- **Goal:** Upgrade Subiza's AI layer to match and exceed Chatwoot Captain v2 while keeping Subiza's BYOK + Managed Gateway + MCP + PII-redaction core intact.
- **Deliverables:**
  1. **Database & Shared (`packages/db`, `packages/shared`):**
     - Migration `0015_m11_ai_intelligence.sql` creating `ai_agent_channel_bindings`, `copilot_threads`, `copilot_messages`, `ai_monitors`, `ai_monitor_matches`, `ai_kb_suggestions` + new columns on `ai_agents` and `timeline_events` (`translations_json`, `transcript_text`).
  2. **Multi-Assistant & Production Controls (`packages/ai`, `apps/server/src/modules/ai/`):**
     - Support multiple named `ai_agents` per workspace (e.g., Support AI, Billing AI, Spanish AI) bound to specific channels/inboxes, audience predicates (contact attributes/tags), and active schedule windows.
     - Allow manual **"Assign to AI Assistant"** from the `timeline-pane.tsx` assignee dropdown (sets `status: 'pending_ai'` and queues turn).
     - **Message Burst Coalescing:** Debounce inbound customer messages via `pg-boss` `singletonKey` / `startAfter` (`burst_debounce_ms`, default `2500 ms`) so 4 rapid messages produce 1 coherent AI turn.
     - **Channel Char-Limit Compliance:** Enforce target channel limits (e.g., WhatsApp 4096, Instagram/Messenger 1000/2000, SMS 1600) in prompt constraints + deterministic chunking/summarization fallback before outbound echo.
     - **Inactivity Handling:** Background sweep evaluates `pending_ai` threads past `inactivity_minutes`: `review_and_decide` (LLM judges resolve vs. human handoff), `always_resolve`, or `wait`.
  3. **Conversational Copilot, Editor AI, Auto-Translate & Audio Transcription:**
     - **Conversational Copilot Sidebar (`CopilotTab` in `apps/platform`):** Persistent per-conversation (and global queue) chat thread where agents ask freeform questions (_"Summarize this thread"_, _"What refund policy applies?"_, _"Draft a polite refusal"_, _"Show steps"_), view tool/RAG reasoning steps, and click **Insert into Reply**.
     - **Inline Editor AI (`POST /ai/editor-assist`):** Toolbar actions inside `tiptap-composer.tsx`: **Rephrase**, **Fix Grammar**, **Expand**, **Shorten**, **Tone (Friendly / Formal)**, and **Summarize Thread**.
     - **Two-Way Auto-Translation:** Optional per-workspace/inbox translation using configured LLM provider (or BYOK translation model): translates incoming non-agent-locale messages (cached in `translations_json` + shown inline with "View original") and offers 1-click **"Translate & Send"** on outbound replies.
     - **Voice-Note Transcription:** `pg-boss` job `ai.transcribe-attachment` transcribes uploaded audio/voice notes via OpenAI/Gemini/Whisper-compatible endpoint, saves `transcript_text` on `timeline_events`, and feeds transcripts into RAG/AI context.
  4. **Semantic Intelligence (Monitors, Triage, Memories & Content Gaps):**
     - **Monitors (`modules/ai/monitors.ts`):** Define plain-English theme monitors (title, positive description, exclusion rule). Evaluates new/updated conversations via fast Router model, backfills last 7 days, charts hourly/daily trend spikes, and drills down into matching conversations.
     - **AI Triage:** Add `ai_detects` and `ai_not_detects` condition operators to `packages/workflows/src/conditions.ts` (allowing deterministic workflows to branch on natural-language LLM predicates) + **"Suggest Priority & Labels"** button in `contact-inspector.tsx`.
     - **Contact Memories:** When `memory_enabled` is on, post-resolution summarization extracts durable customer preferences/facts into `contact_notes` (`source='ai_memory'`) and injects top memories into future AI turns.
     - **FAQ & Content Gap Mining:** `pg-boss` job clusters resolved human-handled threads without matching KB hits into `ai_kb_suggestions`, surfaced in `/knowledge` for 1-click Approve & Publish.
- **Exit Criteria:**
  - Unit tests verify burst coalescing, channel character truncation, PII redaction across Copilot & Editor AI paths, and `ai_detects` workflow condition caching; Playwright E2E verifies Copilot sidebar draft insertion and Monitor drill-down.

---

### `M12` — Self-Service Suite: Web Widget Pro & Multi-Portal Help Center

- **Prerequisites:** `M9`, `M11`.
- **Goal:** Upgrade customer self-service across both the `< 15 KB` embeddable Web Widget and the Bun-native SSR Help Center.
- **Deliverables:**
  1. **Database & Shared (`packages/db`, `packages/shared`):**
     - Migration `0016_m12_portals_widget_self_service.sql` creating `kb_portals`, `kb_article_feedback` + `kb_collections` (`portal_id`, `icon_name`), `kb_articles` (`portal_id`, `translation_group_id`, `noindex`, `view_count`, `helpful_count`, `unhelpful_count`, `archived` status), and `workspaces` (`white_label_hide_powered_by`, `logo_url`, `prechat_config_json`).
  2. **Web Widget Self-Service Pack (`apps/widget/src/`):**
     - **Strict Bundle Discipline:** `loader.js` (`< 3 KB`) + `chat.js` (`< 12 KB`) remain untouched in core weight. New capabilities load as separate on-demand chunks (`prechat.js`, `help.js`, `interactive.js`):
       - **Pre-Chat Forms & Email Collect:** Configurable intake form (name, email, phone, custom attribute fields) shown before first message; optional automatic Email Collect prompt for anonymous visitors (feeding `M10` Email Continuity).
       - **In-Widget Help Center Tab:** Search and read published Help Center articles directly inside the Shadow DOM widget via `GET /api/v1/widget/help/search`.
       - **Interactive Messages:** Structured `interactive_payload_json` rendering clickable **Options**, **Cards** (image + title + action buttons), **Article Cards**, and inline **Forms** returning structured submissions back into the timeline.
       - **Popout & Branding:** Pop-out window launcher, custom workspace logo/agent avatar in header, and white-label `"Powered by Subiza"` toggle.
  3. **Multi-Portal, Multi-Locale Help Center (`apps/server/src/modules/help-center/`, `apps/platform/src/components/knowledge/`):**
     - **Multi-Portal Support:** Create multiple `kb_portals` per workspace (per product/brand), each with its own slug, custom domain, logo/favicon, brand color, `noindex` SEO toggle, and default/supported/draft locales.
     - **Public Hybrid Search:** `GET /help/:portalSlug/search?q=...` reusing Subiza's `< 20 ms` pgvector + `tsvector` RRF engine (scoped strictly to `published` + `public` articles in that portal/locale) with instant search bar in the SSR portal.
     - **TipTap WYSIWYG Block Editor (`apps/platform`):** Replace plain Markdown textarea in `articles-card.tsx` with a TipTap block editor supporting slash commands (`/table`, `/callout`, `/code`, `/image`, `/video`), resizable images, **direct MP4 video uploads (up to 40 MB)** with progress/retry, and YouTube/Vimeo/Loom embeds—serializing cleanly to Markdown (`content_markdown`) + sanitized HTML (`compiled_html_cache`) so GitOps (`subiza docs push`), `.md` endpoints, and `llms.txt` stay 100% compatible.
     - **Multi-Locale & AI Translation:** Link translations via `translation_group_id`, add portal language switcher, support `draft_locales` (previewable by authenticated agents, hidden publicly), and 1-click **"Translate Article with AI"**.
     - **Ergonomics & Feedback:** Category icon picker & drag-and-drop `sortOrder`, `archived` article status, bulk publish/archive/delete, article view counter + _"Was this helpful?"_ feedback widget, and self-serve Custom Domain DNS (`CNAME` check) & Caddy TLS status indicator in UI.
- **Exit Criteria:**
  - `bun run check:widget-size` proves `loader.js + chat.js` stays `< 15 KB` gzipped; Playwright tests verify Pre-chat form submission -> Contact attribute persistence, interactive card click, public Help Center search, and direct MP4 video embed rendering; Help Center cached SSR stays `< 15 ms` TTFB.

---

### `M13` — Dimensional Analytics, Dashboard i18n (Lingui v5) & Enterprise `/ee` (SSO, Custom RBAC, Cloud Billing)

- **Prerequisites:** `M8`, `M9`, `M11`, `M12`.
- **Goal:** Deliver executive-grade operational reporting, localized agent dashboards, and production `/ee` commercial capabilities (SSO, Custom RBAC, Stripe Cloud Billing).
- **Deliverables:**
  1. **Dimensional Analytics & Live View (`packages/db`, `apps/server/src/modules/analytics/`, `apps/platform`):**
     - Migration `0017_m13_dimensional_analytics.sql` adding `analytics_dimension_hourly` & `analytics_dimension_daily`.
     - Extend `pg-boss` `analytics.rollup-all` (60s) to compute metrics sliced by `agent`, `team`, `channel`, `label`, `ai_assistant`, and `sla_policy`—including **`reopened_count`**, **`frt_biz_sum_ms` / `res_biz_sum_ms`** (business-hours adjusted using `packages/workflows/src/sla.ts`), and **AI Handoff Reason** breakdown.
     - **Live View (`GET /analytics/live` + `/ws/agent` delta):** Real-time open/unassigned/unattended counts, live agent availability table (`online`/`away`/`offline` + active chat count vs `maxConcurrentChats`), and per-team queue load.
     - **Drill-Down Reports & CSV Export (`apps/platform`):** Tabs for Overview, Live View, Agents, Teams, Channels, Labels, AI & Handoff, SLA Breaches (filterable table), and CSAT Responses (rating histogram + comment table), with a global **Business Hours vs. Calendar Hours** toggle and streaming `GET /analytics/export.csv`.
  2. **Dashboard i18n & RTL with Lingui v5 (`apps/platform`):**
     - Integrate `@lingui/react`, `@lingui/core`, `@lingui/vite-plugin`, and `@lingui/cli` (ICU MessageFormat + compile-time macro extraction + `.po` catalogs).
     - Wrap all user-facing strings in `apps/platform` with `<Trans>` / `t` + translator comments on ambiguous strings; extract & compile initial 7 locales (`en`, `fr`, `es`, `de`, `rw`, `ar`, `he`).
     - Convert physical directional utilities (`ml-`, `mr-`, `pl-`, `pr-`, `border-l`, `text-left`) to CSS logical properties (`ms-`, `me-`, `ps-`, `pe-`, `border-s`, `text-start`) and dynamically set `<html dir="rtl">` for `ar`/`he`.
     - Add user language switcher in Profile Settings + CI Lingui completeness/compilation check.
  3. **Enterprise `/ee` Module (`ee/`, `apps/server/src/libs/ee-loader.ts`):**
     - **SAML 2.0 & Enterprise OIDC SSO:** Better Auth SSO/SAML plugin mounted inside `ee/` (`sso_providers`), domain-based SSO discovery on `LoginForm` ("Continue with SSO"), JIT user provisioning into workspace with mapped default role.
     - **Custom Roles & Granular RBAC:** `custom_roles` CRUD in `/settings/roles` supporting `conversationScope` (`all` \| `team` \| `assigned_or_unassigned` \| `assigned_only`), `allowedChannelIds`, and module toggles (`contacts`, `analytics`, `knowledge`, `workflows`, `channels`, `settings`). Enforced via a unified `resolveMemberPermissions()` guard across REST routes, WebSocket subscriptions, and conversation/contact search SQL.
     - **Self-Serve Cloud Billing & AI Credits:** Stripe integration inside `ee/billing/` (`workspace_subscriptions`, `ai_credit_ledger`) with `/settings/billing` UI for plan selection (`free`, `starter`, `pro`, `enterprise`), seat-count sync with Stripe Subscriptions, Stripe Customer Portal / invoice history, monthly Managed AI credit grants, and on-demand credit top-ups (`$20 / 1,000` or configurable packs) wired into `apps/server/src/modules/ai/managed-runtime.ts`.
- **Exit Criteria:**
  - `analytics` query benchmark completes `< 30 ms` on 100k synthetic conversations; `ee-isolation.test.ts` passes verifying Core builds/boots with `ee/` deleted; Custom Role search test proves an `assigned_only` agent cannot retrieve other agents' threads via search or WS; Lingui `extract` + `compile` runs cleanly in CI with 0 missing catalog errors.

---

### `M14` — Native Mobile Agent App (`apps/mobile-agent`)

- **Prerequisites:** `M8`, `M9`, `M10`.
- **Goal:** Ship an official iOS & Android mobile app for support agents built with **Expo + Expo Router + Uniwind**, connecting seamlessly to both Subiza Cloud and self-hosted Subiza URLs.
- **Deliverables:**
  1. **Expo App Scaffold (`apps/mobile-agent/`):**
     - Expo SDK + Expo Router file-based navigation + **Uniwind** (Tailwind for React Native) + Zustand + TanStack Query + `expo-secure-store` + `expo-notifications`.
     - **Server URL & Multi-Workspace Selector:** Connect to `https://app.subiza.xyz` or enter any self-hosted Subiza URL (`/api/v1/instance` handshake + TLS validation), switch workspaces in 1 tap.
     - **Authentication:** Email/password, OAuth (`expo-auth-session`), and **TOTP 2FA challenge** (`M8`).
  2. **Core Agent Workflows:**
     - **Inbox Tabs:** `My Inbox`, `Unassigned`, `Participating`, `Pending AI`, `All Open`, `Snoozed` with unread badges and real-time `/ws/agent` sync + pull-to-refresh.
     - **Conversation Timeline & Composer:** View public messages, internal notes, quoted replies, AI traces, and **MCP tool approval cards** (Approve/Reject on the go); send replies, internal notes, `@mentions`, image/file/camera attachments, `#` quick macros, and **1-tap Copilot Draft**; assign agent/team, set priority/labels, snooze, or resolve.
     - **Voice Note Playback:** Stream and play customer audio attachments via HTTP Range 206.
     - **Contacts, Companies & Search:** View customer/company profiles, custom attributes, notes, and previous conversations; global conversation & contact search.
     - **Push Notifications:** Register Expo Push Token (`agent_push_subscriptions` with `kind='expo'`) -> deep-link directly into `/conversation/[id]` on tap.
  3. **Build & Release Pipeline (`eas.json`):**
     - Configure `development`, `preview` (TestFlight / internal APK), and `production` EAS profiles + app icons/splash/universal links.
- **Exit Criteria:**
  - Expo TypeScript + unit tests pass in Turborepo; Detox/Maestro or Expo Simulator smoke test verifies login (incl. custom self-hosted URL), live WS message receipt, MCP approval tap, and deep-link navigation from push payload.

---

## 6. Cross-Cutting Verification & CI Gate Matrix (`M8`–`M14`)

| Gate                     | Command / Tool                                   | Pass Criterion                                                                                                                           |
| :----------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **Typecheck & Lint**     | `bun run typecheck` + `bun run lint`             | Zero TS errors across all `apps/*` (incl. `apps/mobile-agent`) & `packages/*`; zero Biome errors                                         |
| **Unit & Integration**   | `bun run test` (`bun:test`)                      | All assignment-policy concurrency tests, channel webhook/OAuth tests, AI burst/PII/monitor tests, dimensional rollup tests pass          |
| **RLS Tenant Isolation** | `bun run test:rls`                               | Ephemeral Postgres 17 verifies zero cross-tenant reads/writes across all new `M8`–`M13` tables                                           |
| **Widget Bundle Gate**   | `bun run check:widget-size`                      | Core `loader.js` + `chat.js` remains strictly `< 15 KB` gzipped                                                                          |
| **Memory & Perf Gate**   | Docker Compose stats + `k6`                      | 2-container idle RAM `< 350 MB`; API p95 `< 50 ms`; dimensional analytics `< 30 ms` on 100k rows                                         |
| **`/ee` Isolation Gate** | `apps/server/src/__tests__/ee-isolation.test.ts` | Zero static imports of `ee/` in `apps/*` or `packages/*`; Core runs cleanly with `SUBIZA_LICENSE_KEY` unset                              |
| **i18n Catalog Gate**    | `lingui extract --clean` + `lingui compile`      | Zero untranslated source-key regressions in `en` and valid ICU MessageFormat across all 7 locales                                        |
| **E2E Suite**            | `bun run test:e2e` (Playwright)                  | 2FA login, bulk actions, contacts/companies merge, TipTap Help Center MP4 embed, pre-chat widget flow, and custom RBAC search tests pass |

---

## 7. Risk Register & Mitigations (`M8`–`M14`)

| Risk                                                              | Impact                                                                                         | Mitigation                                                                                                                                                                                                        |
| :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Meta App Review & Webhook Rate Limits (Instagram / Messenger)** | Channel onboarding blocked or webhooks throttled under bursts                                  | Implement Meta webhook batching + `pg-boss` durable queue with exponential backoff; document exact Meta permissions (`instagram_manage_messages`, `pages_messaging`) in setup wizard.                             |
| **Gmail / Microsoft 365 OAuth Token Refresh Races**               | Multiple workers refresh an expiring token simultaneously and invalidate refresh tokens        | Guard token refresh behind a per-`channel_connection.id` Postgres advisory lock (`pg_advisory_xact_lock`) before writing new encrypted tokens.                                                                    |
| **LLM Cost Spikes from Monitors, Triage & Auto-Translate**        | High-volume workspaces blow through AI budgets unexpectedly                                    | Route Monitors & `ai_detects` Triage exclusively through the cheapest `router` model slot with short context truncation, per-workspace quota enforcement (`managed-runtime.ts`), and content-hash result caching. |
| **Widget Bundle Creep Past `15 KB` Gzipped**                      | Host-site Core Web Vitals degradation and CI failure                                           | Keep Pre-chat, Help Search, and Interactive Card renderers in isolated dynamic chunks (`prechat.js`, `help.js`, `interactive.js`) loaded only when feature flags or message payloads require them.                |
| **Custom RBAC Permission Bypass in Search or WebSockets**         | `assigned_only` agent reads restricted conversations via global search or `/ws/agent`          | Centralize authorization into a single `buildConversationVisibilityFilter(memberPermissions)` SQL predicate shared across list, detail, search, analytics, and WebSocket subscription handlers.                   |
| **Expo Mobile Self-Hosted TLS / CORS / Cookie Issues**            | Agents cannot sign in to custom self-hosted domains with self-signed or strict cookie policies | Use Bearer token session exchange + `expo-secure-store` (instead of browser cookies) in `apps/mobile-agent` and validate `/api/v1/instance` reachability during server-URL onboarding.                            |
