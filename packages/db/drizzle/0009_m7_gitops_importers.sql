-- M7 migration importer jobs. ADDITIVE: new workspace-scoped table only.
CREATE TABLE "migration_imports" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "source_type" text NOT NULL,
  "status" text DEFAULT 'queued' NOT NULL,
  "config_encrypted" text NOT NULL,
  "stats_json" jsonb DEFAULT '{"contacts":0,"conversations":0,"messages":0,"kbArticles":0,"skipped":0}'::jsonb NOT NULL,
  "error" text,
  "created_by_user_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "started_at" timestamp with time zone,
  "completed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "migration_imports" ADD CONSTRAINT "migration_imports_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "migration_imports" ADD CONSTRAINT "migration_imports_created_by_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "migration_imports_workspace_created_idx" ON "migration_imports" USING btree ("workspace_id","created_at");
--> statement-breakpoint
CREATE INDEX "migration_imports_workspace_status_idx" ON "migration_imports" USING btree ("workspace_id","status");
--> statement-breakpoint
ALTER TABLE migration_imports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE migration_imports FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY migration_imports_isolation ON migration_imports
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON migration_imports TO subiza_app;
