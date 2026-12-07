-- M12: Self-Service Suite — multi-portal Help Center, article feedback, widget pre-chat branding,
-- and interactive message payloads.

CREATE TABLE "kb_portals" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "slug" text NOT NULL,
  "name" text NOT NULL,
  "custom_domain" text,
  "logo_url" text,
  "favicon_url" text,
  "brand_color" text,
  "default_locale" text DEFAULT 'en' NOT NULL,
  "supported_locales_text" text[] DEFAULT ARRAY['en']::text[] NOT NULL,
  "draft_locales_text" text[] DEFAULT ARRAY[]::text[] NOT NULL,
  "noindex" boolean DEFAULT false NOT NULL,
  "ssl_status" text DEFAULT 'pending' NOT NULL,
  "dns_verified_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "kb_portals_ssl_status_ck" CHECK ("ssl_status" IN ('pending', 'verified', 'active', 'error'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_portals_workspace_slug_uidx" ON "kb_portals" USING btree ("workspace_id", "slug");
--> statement-breakpoint
CREATE UNIQUE INDEX "kb_portals_custom_domain_uidx" ON "kb_portals" USING btree ("custom_domain") WHERE "custom_domain" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX "kb_portals_workspace_idx" ON "kb_portals" USING btree ("workspace_id");
--> statement-breakpoint
ALTER TABLE kb_portals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kb_portals FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_portals_isolation ON kb_portals
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_portals TO subiza_app;
--> statement-breakpoint

-- Backfill one legacy/default portal per workspace so existing content remains URL-compatible.
INSERT INTO "kb_portals" ("id", "workspace_id", "slug", "name", "default_locale", "supported_locales_text")
SELECT gen_random_uuid(), w.id, w.slug, w.name || ' Help Center', COALESCE(w.settings_json->>'defaultLocale', 'en'), ARRAY[COALESCE(w.settings_json->>'defaultLocale', 'en')]::text[]
FROM "workspaces" w
ON CONFLICT DO NOTHING;
--> statement-breakpoint

ALTER TABLE "kb_collections" ADD COLUMN IF NOT EXISTS "portal_id" uuid REFERENCES "public"."kb_portals"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "kb_collections" ADD COLUMN IF NOT EXISTS "icon_name" text;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "portal_id" uuid REFERENCES "public"."kb_portals"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "translation_group_id" uuid;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "noindex" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "view_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "helpful_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD COLUMN IF NOT EXISTS "unhelpful_count" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "kb_collections" c SET "portal_id" = p.id
FROM "kb_portals" p
WHERE c.workspace_id = p.workspace_id AND c.portal_id IS NULL;
--> statement-breakpoint
UPDATE "kb_articles" a SET "portal_id" = c.portal_id
FROM "kb_collections" c
WHERE c.id = a.collection_id AND a.portal_id IS NULL AND c.portal_id IS NOT NULL;
--> statement-breakpoint
UPDATE "kb_articles" a SET "portal_id" = p.id
FROM "kb_portals" p
WHERE p.workspace_id = a.workspace_id AND a.portal_id IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_collections_workspace_portal_sort_idx" ON "kb_collections" USING btree ("workspace_id", "portal_id", "sort_order");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_articles_workspace_portal_status_idx" ON "kb_articles" USING btree ("workspace_id", "portal_id", "status", "locale");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_articles_translation_group_idx" ON "kb_articles" USING btree ("workspace_id", "translation_group_id");
--> statement-breakpoint
ALTER TABLE "kb_articles" DROP CONSTRAINT IF EXISTS "kb_articles_status_ck";
--> statement-breakpoint
ALTER TABLE "kb_articles" ADD CONSTRAINT "kb_articles_status_ck" CHECK ("status" IN ('draft', 'published', 'archived'));
--> statement-breakpoint

CREATE TABLE "kb_article_feedback" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "article_id" uuid NOT NULL REFERENCES "public"."kb_articles"("id") ON DELETE cascade,
  "helpful" boolean NOT NULL,
  "comment" text,
  "visitor_hash" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "kb_article_feedback_workspace_article_idx" ON "kb_article_feedback" USING btree ("workspace_id", "article_id");
--> statement-breakpoint
CREATE INDEX "kb_article_feedback_workspace_created_idx" ON "kb_article_feedback" USING btree ("workspace_id", "created_at" DESC);
--> statement-breakpoint
ALTER TABLE kb_article_feedback ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE kb_article_feedback FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY kb_article_feedback_isolation ON kb_article_feedback
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON kb_article_feedback TO subiza_app;
--> statement-breakpoint

ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "white_label_hide_powered_by" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "logo_url" text;
--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "prechat_config_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "interactive_payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
