-- Platform Admin Control Plane & Cloud Managed AI Engine (Vercel AI Gateway)
ALTER TABLE "users" ADD COLUMN "platform_role" text DEFAULT 'user' NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "suspended_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "suspended_reason" text;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "ai_policy_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN "billing_source" text DEFAULT 'byok' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN "fallback_used" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN "error_code" text;
--> statement-breakpoint
CREATE TABLE "platform_ai_providers" (
  "id" uuid PRIMARY KEY NOT NULL,
  "provider" text NOT NULL UNIQUE,
  "display_name" text NOT NULL,
  "credentials_encrypted" text,
  "base_url" text,
  "team_id_or_slug" text,
  "enabled" boolean DEFAULT false NOT NULL,
  "priority" integer DEFAULT 100 NOT NULL,
  "health_status" text DEFAULT 'unknown' NOT NULL,
  "last_tested_at" timestamp with time zone,
  "last_error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "platform_ai_providers_priority_idx" ON "platform_ai_providers" USING btree ("priority");
--> statement-breakpoint
CREATE TABLE "platform_ai_models" (
  "id" uuid PRIMARY KEY NOT NULL,
  "model_ref" text NOT NULL UNIQUE,
  "provider" text NOT NULL,
  "model_id" text NOT NULL,
  "display_name" text NOT NULL,
  "kind" text DEFAULT 'chat' NOT NULL,
  "dimensions" integer,
  "input_cost_per_1m" double precision,
  "output_cost_per_1m" double precision,
  "cached_input_cost_per_1m" double precision,
  "context_window" integer,
  "capabilities_json" jsonb DEFAULT '{"structuredOutput":true,"tools":true,"caching":false,"reasoning":false}'::jsonb NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "platform_ai_models_kind_status_idx" ON "platform_ai_models" USING btree ("kind","status");
--> statement-breakpoint
CREATE INDEX "platform_ai_models_provider_idx" ON "platform_ai_models" USING btree ("provider");
--> statement-breakpoint
CREATE TABLE "platform_ai_routing_profiles" (
  "id" uuid PRIMARY KEY NOT NULL,
  "scope" text NOT NULL,
  "scope_key" text NOT NULL,
  "slots_json" jsonb NOT NULL,
  "quota_json" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "platform_ai_routing_profiles_scope_key_uidx" ON "platform_ai_routing_profiles" USING btree ("scope","scope_key");
--> statement-breakpoint
CREATE TABLE "platform_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "updated_by_user_id" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "platform_audit_logs" (
  "id" uuid PRIMARY KEY NOT NULL,
  "actor_user_id" uuid,
  "action" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" text NOT NULL,
  "reason" text,
  "before_json" jsonb,
  "after_json" jsonb,
  "ip_address" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_audit_logs" ADD CONSTRAINT "platform_audit_logs_actor_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "platform_audit_logs_created_idx" ON "platform_audit_logs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "platform_audit_logs_target_idx" ON "platform_audit_logs" USING btree ("target_type","target_id");
--> statement-breakpoint
CREATE TABLE "admin_impersonation_sessions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "admin_user_id" uuid NOT NULL,
  "workspace_id" uuid NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "reason" text NOT NULL,
  "read_only" boolean DEFAULT true NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_impersonation_sessions" ADD CONSTRAINT "admin_impersonation_sessions_admin_user_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "admin_impersonation_sessions" ADD CONSTRAINT "admin_impersonation_sessions_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "admin_impersonation_sessions_admin_idx" ON "admin_impersonation_sessions" USING btree ("admin_user_id","expires_at");
--> statement-breakpoint
CREATE INDEX "admin_impersonation_sessions_workspace_idx" ON "admin_impersonation_sessions" USING btree ("workspace_id");
--> statement-breakpoint
-- Seed Vercel AI Gateway as primary Cloud provider + optional direct fallback rows
INSERT INTO "platform_ai_providers" ("id", "provider", "display_name", "enabled", "priority", "base_url")
VALUES
  ('01950000-0000-7000-8000-000000000001', 'gateway', 'Vercel AI Gateway', true, 10, 'https://ai-gateway.vercel.sh/v4/ai'),
  ('01950000-0000-7000-8000-000000000002', 'openai', 'OpenAI (Direct)', false, 20, null),
  ('01950000-0000-7000-8000-000000000003', 'anthropic', 'Anthropic (Direct)', false, 30, null),
  ('01950000-0000-7000-8000-000000000004', 'gemini', 'Google Gemini (Direct)', false, 40, null),
  ('01950000-0000-7000-8000-000000000005', 'openrouter', 'OpenRouter (Fallback)', false, 50, 'https://openrouter.ai/api/v1')
ON CONFLICT ("provider") DO NOTHING;
--> statement-breakpoint
-- Seed baseline Gateway models & pricing (USD per 1M tokens)
INSERT INTO "platform_ai_models" ("id", "model_ref", "provider", "model_id", "display_name", "kind", "dimensions", "input_cost_per_1m", "output_cost_per_1m", "cached_input_cost_per_1m", "context_window", "capabilities_json", "status")
VALUES
  ('01950000-0000-7000-8001-000000000001', 'gateway:openai/gpt-4.1-nano', 'gateway', 'openai/gpt-4.1-nano', 'GPT-4.1 Nano (Gateway)', 'chat', null, 0.10, 0.40, 0.025, 1047576, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000002', 'gateway:openai/gpt-4.1-mini', 'gateway', 'openai/gpt-4.1-mini', 'GPT-4.1 Mini (Gateway)', 'chat', null, 0.40, 1.60, 0.10, 1047576, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000003', 'gateway:openai/gpt-4.1', 'gateway', 'openai/gpt-4.1', 'GPT-4.1 (Gateway)', 'chat', null, 2.00, 8.00, 0.50, 1047576, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000004', 'gateway:anthropic/claude-haiku-4.5', 'gateway', 'anthropic/claude-haiku-4.5', 'Claude Haiku 4.5 (Gateway)', 'chat', null, 1.00, 5.00, 0.10, 200000, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000005', 'gateway:anthropic/claude-sonnet-4.5', 'gateway', 'anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5 (Gateway)', 'chat', null, 3.00, 15.00, 0.30, 200000, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":true}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000006', 'gateway:google/gemini-2.5-flash', 'gateway', 'google/gemini-2.5-flash', 'Gemini 2.5 Flash (Gateway)', 'chat', null, 0.30, 2.50, 0.075, 1048576, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":true}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000007', 'gateway:google/gemini-2.5-pro', 'gateway', 'google/gemini-2.5-pro', 'Gemini 2.5 Pro (Gateway)', 'chat', null, 1.25, 10.00, 0.3125, 1048576, '{"structuredOutput":true,"tools":true,"caching":true,"reasoning":true}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000008', 'gateway:openai/text-embedding-3-small', 'gateway', 'openai/text-embedding-3-small', 'OpenAI Text Embedding 3 Small (Gateway)', 'embedding', 1536, 0.02, 0, null, 8191, '{"structuredOutput":false,"tools":false,"caching":false,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000009', 'gateway:openai/text-embedding-3-large', 'gateway', 'openai/text-embedding-3-large', 'OpenAI Text Embedding 3 Large (Gateway)', 'embedding', 3072, 0.13, 0, null, 8191, '{"structuredOutput":false,"tools":false,"caching":false,"reasoning":false}'::jsonb, 'active'),
  ('01950000-0000-7000-8001-000000000010', 'gateway:google/gemini-embedding-001', 'gateway', 'google/gemini-embedding-001', 'Gemini Embedding 001 (Gateway)', 'embedding', 1536, 0.02, 0, null, 2048, '{"structuredOutput":false,"tools":false,"caching":false,"reasoning":false}'::jsonb, 'active')
ON CONFLICT ("model_ref") DO NOTHING;
--> statement-breakpoint
-- Seed default routing profiles for global + free/starter/pro/enterprise
INSERT INTO "platform_ai_routing_profiles" ("id", "scope", "scope_key", "slots_json", "quota_json")
VALUES
  (
    '01950000-0000-7000-8002-000000000001',
    'global',
    'default',
    '{"router":{"primaryModelRef":"gateway:google/gemini-2.5-flash","fallbackModelRefs":["gateway:openai/gpt-4.1-nano"],"canaryModelRef":null,"canaryPercent":0,"temperature":0,"maxOutputTokens":500,"timeoutMs":15000},"support_agent":{"primaryModelRef":"gateway:openai/gpt-4.1-mini","fallbackModelRefs":["gateway:google/gemini-2.5-flash","gateway:anthropic/claude-haiku-4.5"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.2,"maxOutputTokens":2400,"timeoutMs":30000},"copilot":{"primaryModelRef":"gateway:anthropic/claude-sonnet-4.5","fallbackModelRefs":["gateway:openai/gpt-4.1"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.3,"maxOutputTokens":2200,"timeoutMs":30000},"embedding":{"primaryModelRef":"gateway:openai/text-embedding-3-small","dimensions":1536}}'::jsonb,
    '{"monthlyBudgetUsd":25,"monthlyTokenLimit":5000000,"softAlertPercent":80,"overBudgetAction":"downgrade_model","downgradeModelRef":"gateway:openai/gpt-4.1-nano"}'::jsonb
  ),
  (
    '01950000-0000-7000-8002-000000000002',
    'plan_tier',
    'free',
    '{"router":{"primaryModelRef":"gateway:openai/gpt-4.1-nano","fallbackModelRefs":["gateway:google/gemini-2.5-flash"],"canaryModelRef":null,"canaryPercent":0,"temperature":0,"maxOutputTokens":500,"timeoutMs":15000},"support_agent":{"primaryModelRef":"gateway:google/gemini-2.5-flash","fallbackModelRefs":["gateway:openai/gpt-4.1-nano"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.2,"maxOutputTokens":1800,"timeoutMs":25000},"copilot":{"primaryModelRef":"gateway:openai/gpt-4.1-mini","fallbackModelRefs":["gateway:google/gemini-2.5-flash"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.3,"maxOutputTokens":1800,"timeoutMs":25000},"embedding":{"primaryModelRef":"gateway:openai/text-embedding-3-small","dimensions":1536}}'::jsonb,
    '{"monthlyBudgetUsd":5,"monthlyTokenLimit":1000000,"softAlertPercent":80,"overBudgetAction":"copilot_only","downgradeModelRef":"gateway:openai/gpt-4.1-nano"}'::jsonb
  ),
  (
    '01950000-0000-7000-8002-000000000003',
    'plan_tier',
    'starter',
    '{"router":{"primaryModelRef":"gateway:google/gemini-2.5-flash","fallbackModelRefs":["gateway:openai/gpt-4.1-nano"],"canaryModelRef":null,"canaryPercent":0,"temperature":0,"maxOutputTokens":500,"timeoutMs":15000},"support_agent":{"primaryModelRef":"gateway:openai/gpt-4.1-mini","fallbackModelRefs":["gateway:google/gemini-2.5-flash"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.2,"maxOutputTokens":2400,"timeoutMs":30000},"copilot":{"primaryModelRef":"gateway:openai/gpt-4.1-mini","fallbackModelRefs":["gateway:anthropic/claude-haiku-4.5"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.3,"maxOutputTokens":2200,"timeoutMs":30000},"embedding":{"primaryModelRef":"gateway:openai/text-embedding-3-small","dimensions":1536}}'::jsonb,
    '{"monthlyBudgetUsd":25,"monthlyTokenLimit":5000000,"softAlertPercent":80,"overBudgetAction":"downgrade_model","downgradeModelRef":"gateway:openai/gpt-4.1-nano"}'::jsonb
  ),
  (
    '01950000-0000-7000-8002-000000000004',
    'plan_tier',
    'pro',
    '{"router":{"primaryModelRef":"gateway:google/gemini-2.5-flash","fallbackModelRefs":["gateway:openai/gpt-4.1-mini"],"canaryModelRef":null,"canaryPercent":0,"temperature":0,"maxOutputTokens":500,"timeoutMs":15000},"support_agent":{"primaryModelRef":"gateway:anthropic/claude-haiku-4.5","fallbackModelRefs":["gateway:openai/gpt-4.1-mini"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.2,"maxOutputTokens":2400,"timeoutMs":30000},"copilot":{"primaryModelRef":"gateway:anthropic/claude-sonnet-4.5","fallbackModelRefs":["gateway:openai/gpt-4.1"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.3,"maxOutputTokens":2400,"timeoutMs":35000},"embedding":{"primaryModelRef":"gateway:openai/text-embedding-3-small","dimensions":1536}}'::jsonb,
    '{"monthlyBudgetUsd":150,"monthlyTokenLimit":25000000,"softAlertPercent":80,"overBudgetAction":"downgrade_model","downgradeModelRef":"gateway:google/gemini-2.5-flash"}'::jsonb
  ),
  (
    '01950000-0000-7000-8002-000000000005',
    'plan_tier',
    'enterprise',
    '{"router":{"primaryModelRef":"gateway:google/gemini-2.5-flash","fallbackModelRefs":["gateway:openai/gpt-4.1-mini"],"canaryModelRef":null,"canaryPercent":0,"temperature":0,"maxOutputTokens":500,"timeoutMs":15000},"support_agent":{"primaryModelRef":"gateway:anthropic/claude-sonnet-4.5","fallbackModelRefs":["gateway:openai/gpt-4.1","gateway:google/gemini-2.5-pro"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.2,"maxOutputTokens":3200,"timeoutMs":45000},"copilot":{"primaryModelRef":"gateway:anthropic/claude-sonnet-4.5","fallbackModelRefs":["gateway:openai/gpt-4.1"],"canaryModelRef":null,"canaryPercent":0,"temperature":0.3,"maxOutputTokens":3200,"timeoutMs":45000},"embedding":{"primaryModelRef":"gateway:openai/text-embedding-3-small","dimensions":1536}}'::jsonb,
    '{"monthlyBudgetUsd":null,"monthlyTokenLimit":null,"softAlertPercent":85,"overBudgetAction":"warn_only","downgradeModelRef":null}'::jsonb
  )
ON CONFLICT ("scope", "scope_key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "platform_settings" ("key", "value_json")
VALUES
  ('ai.kill_switch', '{"mode":"active","reason":""}'::jsonb),
  ('platform.flags', '{"signupEnabledOverride":null,"defaultMaxOwnedWorkspaces":3,"maintenanceMode":false,"announcement":null}'::jsonb)
ON CONFLICT ("key") DO NOTHING;
