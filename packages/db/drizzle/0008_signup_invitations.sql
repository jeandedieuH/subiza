-- Sign-up & workspace onboarding: invitations table plus narrowly scoped
-- SECURITY DEFINER helpers for lookups that must work before a user has workspace context.
CREATE TABLE "workspace_invitations" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"email" text NOT NULL,"role" text DEFAULT 'agent' NOT NULL,"token_hash" text NOT NULL,"invited_by_user_id" uuid,"expires_at" timestamp with time zone NOT NULL,"accepted_at" timestamp with time zone,"accepted_by_user_id" uuid,"revoked_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL,CONSTRAINT "workspace_invitations_token_hash_unique" UNIQUE("token_hash"));
--> statement-breakpoint
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_invited_by_user_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_invitations" ADD CONSTRAINT "workspace_invitations_accepted_by_user_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_invitations_pending_email_uidx" ON "workspace_invitations" USING btree ("workspace_id","email") WHERE accepted_at IS NULL AND revoked_at IS NULL;
--> statement-breakpoint
CREATE INDEX "workspace_invitations_email_idx" ON "workspace_invitations" USING btree ("email");
--> statement-breakpoint

-- Tenant isolation identical to other workspace-owned tables.
ALTER TABLE workspace_invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE workspace_invitations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workspace_invitations_isolation ON workspace_invitations
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_invitations TO subiza_app;
--> statement-breakpoint

-- Global slug uniqueness check; returns only a boolean so no tenant data leaks.
CREATE OR REPLACE FUNCTION subiza_is_workspace_slug_available(p_slug text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT NOT EXISTS (SELECT 1 FROM workspaces WHERE slug = lower(p_slug));
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_is_workspace_slug_available(text) TO subiza_app;
--> statement-breakpoint

-- Resolves an invitation by token hash (the caller must already possess the raw token).
CREATE OR REPLACE FUNCTION subiza_find_invitation(p_token_hash text)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  workspace_slug text,
  email text,
  role text,
  expires_at timestamp with time zone,
  accepted_at timestamp with time zone,
  revoked_at timestamp with time zone
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT i.id, i.workspace_id, w.name, w.slug, i.email, i.role, i.expires_at, i.accepted_at, i.revoked_at
  FROM workspace_invitations i
  JOIN workspaces w ON w.id = i.workspace_id
  WHERE i.token_hash = p_token_hash
  LIMIT 1;
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_find_invitation(text) TO subiza_app;
--> statement-breakpoint

-- Used by the sign-up gate: lets invitees with a provider-verified email (OAuth/magic link) register.
CREATE OR REPLACE FUNCTION subiza_has_pending_invitation(p_email text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM workspace_invitations
    WHERE email = lower(p_email)
      AND accepted_at IS NULL
      AND revoked_at IS NULL
      AND expires_at > now()
  );
$$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION subiza_has_pending_invitation(text) TO subiza_app;
