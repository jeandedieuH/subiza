-- M11: Next-Gen AI — Multi-Assistant, Conversational Copilot, Editor AI & Semantic Intelligence.

ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "inactivity_mode" text DEFAULT 'wait' NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "inactivity_minutes" integer DEFAULT 1440 NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "closing_message_markdown" text;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "burst_debounce_ms" integer DEFAULT 2500 NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "memory_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "faq_mining_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD COLUMN IF NOT EXISTS "include_citations" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "ai_agents" DROP CONSTRAINT IF EXISTS "ai_agents_inactivity_mode_ck";
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD CONSTRAINT "ai_agents_inactivity_mode_ck"
  CHECK ("inactivity_mode" IN ('review_and_decide', 'always_resolve', 'wait'));
--> statement-breakpoint

ALTER TABLE "conversations" ADD COLUMN IF NOT EXISTS "ai_handoff_reason" text;
--> statement-breakpoint

ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "translations_json" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "transcript_text" text;
--> statement-breakpoint

CREATE TABLE "ai_agent_channel_bindings" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "ai_agent_id" uuid NOT NULL REFERENCES "public"."ai_agents"("id") ON DELETE cascade,
  "channel_connection_id" uuid REFERENCES "public"."channel_connections"("id") ON DELETE set null,
  "channel_type" text,
  "audience_rules_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "schedule_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "priority" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_agent_channel_bindings_workspace_agent_idx" ON "ai_agent_channel_bindings" USING btree ("workspace_id", "ai_agent_id");
--> statement-breakpoint
CREATE INDEX "ai_agent_channel_bindings_agent_idx" ON "ai_agent_channel_bindings" USING btree ("ai_agent_id");
--> statement-breakpoint
CREATE INDEX "ai_agent_channel_bindings_connection_idx" ON "ai_agent_channel_bindings" USING btree ("channel_connection_id");
--> statement-breakpoint
ALTER TABLE ai_agent_channel_bindings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_agent_channel_bindings FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_agent_channel_bindings_isolation ON ai_agent_channel_bindings
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_agent_channel_bindings TO subiza_app;
--> statement-breakpoint

CREATE TABLE "copilot_threads" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "conversation_id" uuid REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "ai_agent_id" uuid REFERENCES "public"."ai_agents"("id") ON DELETE set null,
  "title" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "copilot_threads_workspace_conv_idx" ON "copilot_threads" USING btree ("workspace_id", "conversation_id", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX "copilot_threads_workspace_user_idx" ON "copilot_threads" USING btree ("workspace_id", "user_id", "updated_at" DESC);
--> statement-breakpoint
CREATE INDEX "copilot_threads_conversation_idx" ON "copilot_threads" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX "copilot_threads_ai_agent_idx" ON "copilot_threads" USING btree ("ai_agent_id");
--> statement-breakpoint
ALTER TABLE copilot_threads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE copilot_threads FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY copilot_threads_isolation ON copilot_threads
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON copilot_threads TO subiza_app;
--> statement-breakpoint

CREATE TABLE "copilot_messages" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "thread_id" uuid NOT NULL REFERENCES "public"."copilot_threads"("id") ON DELETE cascade,
  "role" text NOT NULL,
  "content_markdown" text NOT NULL,
  "steps_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "citations_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "suggested_reply_markdown" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "copilot_messages_role_ck" CHECK ("role" IN ('user', 'assistant'))
);
--> statement-breakpoint
CREATE INDEX "copilot_messages_workspace_thread_created_idx" ON "copilot_messages" USING btree ("workspace_id", "thread_id", "created_at" ASC);
--> statement-breakpoint
CREATE INDEX "copilot_messages_thread_idx" ON "copilot_messages" USING btree ("thread_id");
--> statement-breakpoint
ALTER TABLE copilot_messages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE copilot_messages FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY copilot_messages_isolation ON copilot_messages
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON copilot_messages TO subiza_app;
--> statement-breakpoint

CREATE TABLE "ai_monitors" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "description_prompt" text NOT NULL,
  "exclude_prompt" text,
  "enabled" boolean DEFAULT true NOT NULL,
  "last_backfilled_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ai_monitors_workspace_enabled_idx" ON "ai_monitors" USING btree ("workspace_id", "enabled");
--> statement-breakpoint
ALTER TABLE ai_monitors ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_monitors FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_monitors_isolation ON ai_monitors
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_monitors TO subiza_app;
--> statement-breakpoint

CREATE TABLE "ai_monitor_matches" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "monitor_id" uuid NOT NULL REFERENCES "public"."ai_monitors"("id") ON DELETE cascade,
  "conversation_id" uuid NOT NULL REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "matched_at" timestamp with time zone DEFAULT now() NOT NULL,
  "confidence" double precision DEFAULT 0.5 NOT NULL,
  "rationale" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_monitor_matches_workspace_monitor_conv_uidx" ON "ai_monitor_matches" USING btree ("workspace_id", "monitor_id", "conversation_id");
--> statement-breakpoint
CREATE INDEX "ai_monitor_matches_workspace_matched_idx" ON "ai_monitor_matches" USING btree ("workspace_id", "monitor_id", "matched_at" DESC);
--> statement-breakpoint
CREATE INDEX "ai_monitor_matches_monitor_idx" ON "ai_monitor_matches" USING btree ("monitor_id");
--> statement-breakpoint
CREATE INDEX "ai_monitor_matches_conversation_idx" ON "ai_monitor_matches" USING btree ("conversation_id");
--> statement-breakpoint
ALTER TABLE ai_monitor_matches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_monitor_matches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_monitor_matches_isolation ON ai_monitor_matches
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_monitor_matches TO subiza_app;
--> statement-breakpoint

CREATE TABLE "ai_kb_suggestions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "ai_agent_id" uuid REFERENCES "public"."ai_agents"("id") ON DELETE set null,
  "source_conversation_id" uuid REFERENCES "public"."conversations"("id") ON DELETE set null,
  "question" text NOT NULL,
  "proposed_answer_markdown" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "published_article_id" uuid REFERENCES "public"."kb_articles"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "ai_kb_suggestions_status_ck" CHECK ("status" IN ('pending', 'approved', 'dismissed'))
);
--> statement-breakpoint
CREATE INDEX "ai_kb_suggestions_workspace_status_idx" ON "ai_kb_suggestions" USING btree ("workspace_id", "status", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "ai_kb_suggestions_ai_agent_idx" ON "ai_kb_suggestions" USING btree ("ai_agent_id");
--> statement-breakpoint
CREATE INDEX "ai_kb_suggestions_source_conv_idx" ON "ai_kb_suggestions" USING btree ("source_conversation_id");
--> statement-breakpoint
CREATE INDEX "ai_kb_suggestions_published_article_idx" ON "ai_kb_suggestions" USING btree ("published_article_id");
--> statement-breakpoint
ALTER TABLE ai_kb_suggestions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE ai_kb_suggestions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_kb_suggestions_isolation ON ai_kb_suggestions
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_kb_suggestions TO subiza_app;
