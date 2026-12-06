-- M9: Full Contacts CRM, B2B Companies, Contact Notes, Typed Custom Attributes & Saved Segments.

CREATE TABLE "companies" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "domain" text,
  "description" text,
  "logo_url" text,
  "attributes_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "companies_workspace_domain_uidx" ON "companies" USING btree ("workspace_id", lower("domain")) WHERE "domain" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "companies_workspace_name_idx" ON "companies" USING btree ("workspace_id", "name");
--> statement-breakpoint
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE companies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY companies_isolation ON companies
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON companies TO subiza_app;
--> statement-breakpoint

CREATE TABLE "contact_notes" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "contact_id" uuid NOT NULL REFERENCES "public"."contacts"("id") ON DELETE cascade,
  "author_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "source" text DEFAULT 'agent' NOT NULL,
  "body_markdown" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "contact_notes_workspace_contact_created_idx" ON "contact_notes" USING btree ("workspace_id", "contact_id", "created_at" DESC);
--> statement-breakpoint
ALTER TABLE contact_notes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contact_notes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contact_notes_isolation ON contact_notes
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON contact_notes TO subiza_app;
--> statement-breakpoint

CREATE TABLE "custom_attribute_definitions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "scope" text NOT NULL,
  "key" text NOT NULL,
  "display_name" text NOT NULL,
  "data_type" text NOT NULL,
  "options_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "description" text,
  "required" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "custom_attribute_definitions_workspace_scope_key_uidx" ON "custom_attribute_definitions" USING btree ("workspace_id", "scope", "key");
--> statement-breakpoint
ALTER TABLE custom_attribute_definitions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE custom_attribute_definitions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY custom_attribute_definitions_isolation ON custom_attribute_definitions
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON custom_attribute_definitions TO subiza_app;
--> statement-breakpoint

CREATE TABLE "saved_segments" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "scope" text NOT NULL,
  "filters_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "saved_segments_workspace_scope_name_uidx" ON "saved_segments" USING btree ("workspace_id", "scope", "name");
--> statement-breakpoint
ALTER TABLE saved_segments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE saved_segments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY saved_segments_isolation ON saved_segments
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON saved_segments TO subiza_app;
--> statement-breakpoint

-- Bookkeeping for asynchronous CSV contact imports processed through pg-boss.
CREATE TABLE "contact_import_jobs" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "status" text DEFAULT 'pending' NOT NULL,
  "total_rows" integer DEFAULT 0 NOT NULL,
  "processed_rows" integer DEFAULT 0 NOT NULL,
  "created_count" integer DEFAULT 0 NOT NULL,
  "updated_count" integer DEFAULT 0 NOT NULL,
  "skipped_count" integer DEFAULT 0 NOT NULL,
  "error_count" integer DEFAULT 0 NOT NULL,
  "errors_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "column_mapping_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "contact_import_jobs_workspace_created_idx" ON "contact_import_jobs" USING btree ("workspace_id", "created_at" DESC);
--> statement-breakpoint
ALTER TABLE contact_import_jobs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE contact_import_jobs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY contact_import_jobs_isolation ON contact_import_jobs
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON contact_import_jobs TO subiza_app;
--> statement-breakpoint

ALTER TABLE "contacts"
  ADD COLUMN IF NOT EXISTS "company_id" uuid REFERENCES "public"."companies"("id") ON DELETE set null,
  ADD COLUMN IF NOT EXISTS "blocked_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "blocked_reason" text,
  ADD COLUMN IF NOT EXISTS "avatar_url" text,
  ADD COLUMN IF NOT EXISTS "location" text,
  ADD COLUMN IF NOT EXISTS "social_profiles_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacts_workspace_company_idx" ON "contacts" USING btree ("workspace_id", "company_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacts_workspace_blocked_idx" ON "contacts" USING btree ("workspace_id", "blocked_at") WHERE "blocked_at" IS NOT NULL;
