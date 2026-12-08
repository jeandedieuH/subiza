-- M13: Dimensional Analytics, Reopen Tracking & Enterprise (/ee) Governance & Billing

ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "reopened_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint

CREATE TABLE "analytics_dimension_hourly" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "bucket_at" timestamp with time zone NOT NULL,
  "dimension_type" text NOT NULL,
  "dimension_key" text NOT NULL,
  "conversations_opened" integer DEFAULT 0 NOT NULL,
  "conversations_resolved" integer DEFAULT 0 NOT NULL,
  "reopened_count" integer DEFAULT 0 NOT NULL,
  "frt_cal_sum_ms" bigint DEFAULT 0 NOT NULL,
  "frt_biz_sum_ms" bigint DEFAULT 0 NOT NULL,
  "frt_count" integer DEFAULT 0 NOT NULL,
  "res_cal_sum_ms" bigint DEFAULT 0 NOT NULL,
  "res_biz_sum_ms" bigint DEFAULT 0 NOT NULL,
  "res_count" integer DEFAULT 0 NOT NULL,
  "sla_met_count" integer DEFAULT 0 NOT NULL,
  "sla_breach_count" integer DEFAULT 0 NOT NULL,
  "ai_resolved_count" integer DEFAULT 0 NOT NULL,
  "ai_handed_off_count" integer DEFAULT 0 NOT NULL,
  "csat_sum" integer DEFAULT 0 NOT NULL,
  "csat_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "analytics_dim_hourly_type_ck" CHECK ("dimension_type" IN ('agent', 'team', 'channel', 'label', 'ai_assistant', 'sla_policy'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_dim_hourly_ws_bucket_dim_uidx" ON "analytics_dimension_hourly" USING btree ("workspace_id", "bucket_at", "dimension_type", "dimension_key");
--> statement-breakpoint
CREATE INDEX "analytics_dim_hourly_ws_type_bucket_idx" ON "analytics_dimension_hourly" USING btree ("workspace_id", "dimension_type", "bucket_at");
--> statement-breakpoint
ALTER TABLE analytics_dimension_hourly ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE analytics_dimension_hourly FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY analytics_dimension_hourly_isolation ON analytics_dimension_hourly
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON analytics_dimension_hourly TO subiza_app;
--> statement-breakpoint

CREATE TABLE "analytics_dimension_daily" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "bucket_at" timestamp with time zone NOT NULL,
  "dimension_type" text NOT NULL,
  "dimension_key" text NOT NULL,
  "conversations_opened" integer DEFAULT 0 NOT NULL,
  "conversations_resolved" integer DEFAULT 0 NOT NULL,
  "reopened_count" integer DEFAULT 0 NOT NULL,
  "frt_cal_sum_ms" bigint DEFAULT 0 NOT NULL,
  "frt_biz_sum_ms" bigint DEFAULT 0 NOT NULL,
  "frt_count" integer DEFAULT 0 NOT NULL,
  "res_cal_sum_ms" bigint DEFAULT 0 NOT NULL,
  "res_biz_sum_ms" bigint DEFAULT 0 NOT NULL,
  "res_count" integer DEFAULT 0 NOT NULL,
  "sla_met_count" integer DEFAULT 0 NOT NULL,
  "sla_breach_count" integer DEFAULT 0 NOT NULL,
  "ai_resolved_count" integer DEFAULT 0 NOT NULL,
  "ai_handed_off_count" integer DEFAULT 0 NOT NULL,
  "csat_sum" integer DEFAULT 0 NOT NULL,
  "csat_count" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "analytics_dim_daily_type_ck" CHECK ("dimension_type" IN ('agent', 'team', 'channel', 'label', 'ai_assistant', 'sla_policy'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_dim_daily_ws_bucket_dim_uidx" ON "analytics_dimension_daily" USING btree ("workspace_id", "bucket_at", "dimension_type", "dimension_key");
--> statement-breakpoint
CREATE INDEX "analytics_dim_daily_ws_type_bucket_idx" ON "analytics_dimension_daily" USING btree ("workspace_id", "dimension_type", "bucket_at");
--> statement-breakpoint
ALTER TABLE analytics_dimension_daily ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE analytics_dimension_daily FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY analytics_dimension_daily_isolation ON analytics_dimension_daily
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON analytics_dimension_daily TO subiza_app;
--> statement-breakpoint

CREATE TABLE "custom_roles" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "description" text,
  "permissions_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "custom_roles_workspace_name_uidx" ON "custom_roles" USING btree ("workspace_id", "name");
--> statement-breakpoint
CREATE INDEX "custom_roles_workspace_idx" ON "custom_roles" USING btree ("workspace_id");
--> statement-breakpoint
ALTER TABLE custom_roles ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE custom_roles FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY custom_roles_isolation ON custom_roles
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON custom_roles TO subiza_app;
--> statement-breakpoint

ALTER TABLE "workspace_members" ADD COLUMN IF NOT EXISTS "custom_role_id" uuid REFERENCES "public"."custom_roles"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workspace_members_custom_role_idx" ON "workspace_members" USING btree ("workspace_id", "custom_role_id");
--> statement-breakpoint

CREATE TABLE "sso_providers" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "provider_type" text NOT NULL,
  "domain" text NOT NULL,
  "issuer" text NOT NULL,
  "metadata_xml_or_url" text,
  "client_id" text,
  "client_secret_encrypted" text,
  "default_role" text DEFAULT 'agent' NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "sso_providers_type_ck" CHECK ("provider_type" IN ('saml', 'oidc')),
  CONSTRAINT "sso_providers_default_role_ck" CHECK ("default_role" IN ('admin', 'agent', 'viewer'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "sso_providers_workspace_domain_uidx" ON "sso_providers" USING btree ("workspace_id", "domain");
--> statement-breakpoint
CREATE INDEX "sso_providers_enabled_domain_idx" ON "sso_providers" USING btree (lower("domain")) WHERE "enabled" = true;
--> statement-breakpoint
ALTER TABLE sso_providers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sso_providers FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY sso_providers_isolation ON sso_providers
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sso_providers TO subiza_app;
--> statement-breakpoint

CREATE TABLE "workspace_subscriptions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL UNIQUE REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "stripe_customer_id" text,
  "stripe_subscription_id" text,
  "plan_tier" text DEFAULT 'free' NOT NULL,
  "seat_limit" integer DEFAULT 5 NOT NULL,
  "ai_credit_balance" integer DEFAULT 0 NOT NULL,
  "current_period_end" timestamp with time zone,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "workspace_subscriptions_stripe_customer_idx" ON "workspace_subscriptions" USING btree ("stripe_customer_id");
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workspace_subscriptions_isolation ON workspace_subscriptions
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_subscriptions TO subiza_app;
--> statement-breakpoint

CREATE TABLE "ai_credit_ledger" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "delta" integer NOT NULL,
  "reason" text NOT NULL,
  "stripe_invoice_id" text,
  "metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_credit_ledger_reason_ck" CHECK ("reason" IN ('monthly_grant', 'topup', 'usage'))
);
--> statement-breakpoint
CREATE INDEX "ai_credit_ledger_workspace_created_idx" ON "ai_credit_ledger" USING btree ("workspace_id", "created_at" DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_credit_ledger_invoice_uidx" ON "ai_credit_ledger" USING btree ("workspace_id", "stripe_invoice_id") WHERE "stripe_invoice_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE ai_credit_ledger ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_credit_ledger FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_credit_ledger_isolation ON ai_credit_ledger
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_credit_ledger TO subiza_app;
--> statement-breakpoint

-- Narrow SECURITY DEFINER helper so unauthenticated login forms can discover an enabled SSO provider by email domain.
CREATE OR REPLACE FUNCTION subiza_find_sso_provider_by_domain(p_domain text)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_slug text,
  provider_type text,
  domain text,
  issuer text,
  enabled boolean
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT s.id, s.workspace_id, w.slug, s.provider_type, s.domain, s.issuer, s.enabled
  FROM sso_providers s
  JOIN workspaces w ON w.id = s.workspace_id
  WHERE lower(s.domain) = lower(p_domain)
    AND s.enabled = true
    AND w.status = 'active'
  LIMIT 1;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_find_sso_provider_by_domain(text) TO subiza_app;
