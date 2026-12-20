-- Pricing Readiness: Private Help Portals magic-link auth, SSO certificate/OIDC/domain verification/replay protection, and team round-robin cursor.

-- 1. Team round-robin cursor for unified teams.routing_mode fallback
ALTER TABLE "teams" ADD COLUMN IF NOT EXISTS "last_assigned_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null;
--> statement-breakpoint

-- 2. Help Center portal privacy & custom-domain SSL defaults
ALTER TABLE "kb_portals" ADD COLUMN IF NOT EXISTS "visibility" text DEFAULT 'public' NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_portals" ADD COLUMN IF NOT EXISTS "allowed_email_domains_text" text[] DEFAULT ARRAY[]::text[] NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_portals" ADD COLUMN IF NOT EXISTS "allow_known_contacts" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_portals" DROP CONSTRAINT IF EXISTS "kb_portals_visibility_ck";
--> statement-breakpoint
ALTER TABLE "kb_portals" ADD CONSTRAINT "kb_portals_visibility_ck" CHECK ("visibility" IN ('public', 'private'));
--> statement-breakpoint
ALTER TABLE "kb_portals" DROP CONSTRAINT IF EXISTS "kb_portals_ssl_status_ck";
--> statement-breakpoint
ALTER TABLE "kb_portals" ADD CONSTRAINT "kb_portals_ssl_status_ck" CHECK ("ssl_status" IN ('none', 'pending', 'verified', 'active', 'error'));
--> statement-breakpoint
ALTER TABLE "kb_portals" ALTER COLUMN "ssl_status" SET DEFAULT 'none';
--> statement-breakpoint
UPDATE "kb_portals" SET "ssl_status" = 'none' WHERE "custom_domain" IS NULL AND "ssl_status" = 'pending';
--> statement-breakpoint

-- 3. Private Help Portal customer magic-link tokens & sessions
CREATE TABLE IF NOT EXISTS "kb_portal_auth_tokens" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "portal_id" uuid REFERENCES "public"."kb_portals"("id") ON DELETE cascade,
  "email" text NOT NULL,
  "token_hash" text NOT NULL,
  "next_path" text,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kb_portal_auth_tokens_hash_uidx" ON "kb_portal_auth_tokens" USING btree ("token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_portal_auth_tokens_workspace_idx" ON "kb_portal_auth_tokens" USING btree ("workspace_id", "expires_at");
--> statement-breakpoint
ALTER TABLE kb_portal_auth_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kb_portal_auth_tokens FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS kb_portal_auth_tokens_isolation ON kb_portal_auth_tokens;
--> statement-breakpoint
CREATE POLICY kb_portal_auth_tokens_isolation ON kb_portal_auth_tokens
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_portal_auth_tokens TO subiza_app;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "kb_portal_sessions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "portal_id" uuid REFERENCES "public"."kb_portals"("id") ON DELETE cascade,
  "email" text NOT NULL,
  "session_token_hash" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kb_portal_sessions_hash_uidx" ON "kb_portal_sessions" USING btree ("session_token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_portal_sessions_workspace_idx" ON "kb_portal_sessions" USING btree ("workspace_id", "expires_at");
--> statement-breakpoint
ALTER TABLE kb_portal_sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kb_portal_sessions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS kb_portal_sessions_isolation ON kb_portal_sessions;
--> statement-breakpoint
CREATE POLICY kb_portal_sessions_isolation ON kb_portal_sessions
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_portal_sessions TO subiza_app;
--> statement-breakpoint

-- 4. Enterprise SSO certificate, OIDC endpoint overrides, DNS verification & single-use state/replay store
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "idp_certificate_pem" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "sso_url" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "oidc_authorization_endpoint" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "oidc_token_endpoint" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "oidc_userinfo_endpoint" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "oidc_jwks_uri" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "domain_verification_token" text;
--> statement-breakpoint
ALTER TABLE "sso_providers" ADD COLUMN IF NOT EXISTS "domain_verified_at" timestamp with time zone;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "sso_auth_states" (
  "state_id" text PRIMARY KEY NOT NULL,
  "provider_id" uuid NOT NULL REFERENCES "public"."sso_providers"("id") ON DELETE cascade,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "kind" text DEFAULT 'auth_state' NOT NULL,
  "code_verifier" text,
  "nonce" text,
  "request_id" text,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "sso_auth_states_kind_ck" CHECK ("kind" IN ('auth_state', 'saml_assertion'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sso_auth_states_expires_idx" ON "sso_auth_states" USING btree ("expires_at");
--> statement-breakpoint
ALTER TABLE sso_auth_states ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE sso_auth_states FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS sso_auth_states_isolation ON sso_auth_states;
--> statement-breakpoint
CREATE POLICY sso_auth_states_isolation ON sso_auth_states
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON sso_auth_states TO subiza_app;
--> statement-breakpoint

-- Restrict discovery helper to deterministic verified/enterprise ordering (exact cloud entitlement check is also enforced in server code).
DROP FUNCTION IF EXISTS subiza_find_sso_provider_by_domain(text);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION subiza_find_sso_provider_by_domain(p_domain text)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_slug text,
  provider_type text,
  domain text,
  issuer text,
  enabled boolean,
  plan_tier text,
  domain_verified_at timestamp with time zone
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT s.id, s.workspace_id, w.slug, s.provider_type, s.domain, s.issuer, s.enabled, w.plan_tier, s.domain_verified_at
  FROM sso_providers s
  JOIN workspaces w ON w.id = s.workspace_id
  WHERE lower(s.domain) = lower(p_domain)
    AND s.enabled = true
    AND w.status = 'active'
  ORDER BY (s.domain_verified_at IS NOT NULL) DESC, (w.plan_tier = 'enterprise') DESC, s.created_at ASC
  LIMIT 1;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_find_sso_provider_by_domain(text) TO subiza_app;
