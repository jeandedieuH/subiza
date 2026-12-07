-- M12 follow-up: durable metadata for Help Center editor media. Public reads resolve by
-- unguessable UUIDv7 media id, while workspace management remains tenant-scoped through RLS.
-- The additive workspace/timeline columns are repeated idempotently here so databases that
-- applied an intermediate pre-release M12 migration still converge to the final schema.

ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "white_label_hide_powered_by" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "logo_url" text;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "prechat_config_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "interactive_payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "kb_media_assets" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "portal_id" uuid REFERENCES "public"."kb_portals"("id") ON DELETE set null,
  "storage_key" text NOT NULL,
  "filename" text NOT NULL,
  "mime_type" text NOT NULL,
  "size_bytes" integer NOT NULL,
  "alt_text" text,
  "uploaded_by_user_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kb_media_assets_mime_ck" CHECK ("mime_type" IN ('image/png', 'image/jpeg', 'image/gif', 'image/webp', 'video/mp4')),
  CONSTRAINT "kb_media_assets_size_ck" CHECK ("size_bytes" > 0 AND "size_bytes" <= 41943040)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kb_media_assets_storage_key_uidx" ON "kb_media_assets" USING btree ("storage_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_media_assets_workspace_created_idx" ON "kb_media_assets" USING btree ("workspace_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_media_assets_workspace_portal_idx" ON "kb_media_assets" USING btree ("workspace_id", "portal_id");
--> statement-breakpoint
ALTER TABLE kb_media_assets ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kb_media_assets FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS kb_media_assets_isolation ON kb_media_assets;
--> statement-breakpoint
CREATE POLICY kb_media_assets_isolation ON kb_media_assets
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_media_assets TO subiza_app;
