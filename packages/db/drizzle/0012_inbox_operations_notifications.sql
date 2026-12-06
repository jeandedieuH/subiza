-- Inbox Operations, Agent Notification Center, Routing v2, Labels & Saved Views.

CREATE TABLE "agent_notifications" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "conversation_id" uuid REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "timeline_event_id" uuid REFERENCES "public"."timeline_events"("id") ON DELETE set null,
  "kind" text NOT NULL,
  "title" text NOT NULL,
  "body_preview" text DEFAULT '' NOT NULL,
  "read_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agent_notifications_workspace_user_created_idx" ON "agent_notifications" USING btree ("workspace_id", "user_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX "agent_notifications_workspace_user_read_idx" ON "agent_notifications" USING btree ("workspace_id", "user_id", "read_at");
--> statement-breakpoint
ALTER TABLE agent_notifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agent_notifications FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY agent_notifications_isolation ON agent_notifications
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_notifications TO subiza_app;
--> statement-breakpoint

CREATE TABLE "agent_notification_preferences" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "desktop_enabled" boolean DEFAULT true NOT NULL,
  "sound_enabled" boolean DEFAULT true NOT NULL,
  "email_digest_mode" text DEFAULT 'off' NOT NULL,
  "subscribed_events_json" jsonb DEFAULT '["mention","assigned","sla_warning","sla_breach","mcp_approval"]'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_notification_preferences_workspace_user_uidx" ON "agent_notification_preferences" USING btree ("workspace_id", "user_id");
--> statement-breakpoint
ALTER TABLE agent_notification_preferences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agent_notification_preferences FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY agent_notification_preferences_isolation ON agent_notification_preferences
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_notification_preferences TO subiza_app;
--> statement-breakpoint

CREATE TABLE "agent_push_subscriptions" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "kind" text DEFAULT 'web_push' NOT NULL,
  "endpoint_or_token" text NOT NULL,
  "p256dh" text,
  "auth_secret" text,
  "device_name" text,
  "last_seen_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_push_subscriptions_workspace_user_endpoint_uidx" ON "agent_push_subscriptions" USING btree ("workspace_id", "user_id", "endpoint_or_token");
--> statement-breakpoint
ALTER TABLE agent_push_subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE agent_push_subscriptions FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY agent_push_subscriptions_isolation ON agent_push_subscriptions
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON agent_push_subscriptions TO subiza_app;
--> statement-breakpoint

CREATE TABLE "conversation_read_states" (
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "conversation_id" uuid NOT NULL REFERENCES "public"."conversations"("id") ON DELETE cascade,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "last_read_seq" bigint DEFAULT 0 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  PRIMARY KEY ("workspace_id", "conversation_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX "conversation_read_states_workspace_user_idx" ON "conversation_read_states" USING btree ("workspace_id", "user_id");
--> statement-breakpoint
ALTER TABLE conversation_read_states ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE conversation_read_states FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY conversation_read_states_isolation ON conversation_read_states
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON conversation_read_states TO subiza_app;
--> statement-breakpoint

CREATE TABLE "assignment_policies" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "name" text NOT NULL,
  "target_type" text NOT NULL,
  "target_id" uuid,
  "distribution_mode" text DEFAULT 'round_robin' NOT NULL,
  "queue_priority" text DEFAULT 'earliest_created' NOT NULL,
  "respect_presence" boolean DEFAULT true NOT NULL,
  "respect_capacity" boolean DEFAULT true NOT NULL,
  "fair_assign_window_minutes" integer,
  "fair_assign_cap" integer,
  "last_assigned_user_id" uuid REFERENCES "public"."users"("id") ON DELETE set null,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "assignment_policies_workspace_target_enabled_idx" ON "assignment_policies" USING btree ("workspace_id", "target_type", "target_id", "enabled");
--> statement-breakpoint
ALTER TABLE assignment_policies ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE assignment_policies FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY assignment_policies_isolation ON assignment_policies
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON assignment_policies TO subiza_app;
--> statement-breakpoint

CREATE TABLE "workspace_labels" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "slug" text NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "color_hex" text DEFAULT '#6366f1' NOT NULL,
  "show_in_sidebar" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_labels_workspace_slug_uidx" ON "workspace_labels" USING btree ("workspace_id", "slug");
--> statement-breakpoint
ALTER TABLE workspace_labels ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE workspace_labels FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workspace_labels_isolation ON workspace_labels
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_labels TO subiza_app;
--> statement-breakpoint

CREATE TABLE "saved_views" (
  "id" uuid PRIMARY KEY NOT NULL,
  "workspace_id" uuid NOT NULL REFERENCES "public"."workspaces"("id") ON DELETE cascade,
  "owner_user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE cascade,
  "visibility" text DEFAULT 'personal' NOT NULL,
  "name" text NOT NULL,
  "filters_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "sort_by" text DEFAULT 'last_event_at' NOT NULL,
  "sort_dir" text DEFAULT 'desc' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "saved_views_workspace_visibility_owner_idx" ON "saved_views" USING btree ("workspace_id", "visibility", "owner_user_id");
--> statement-breakpoint
ALTER TABLE saved_views ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE saved_views FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY saved_views_isolation ON saved_views
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON saved_views TO subiza_app;
--> statement-breakpoint

ALTER TABLE "workspaces"
  ADD COLUMN IF NOT EXISTS "business_hours_json" jsonb,
  ADD COLUMN IF NOT EXISTS "ooo_enabled" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "ooo_message_markdown" text,
  ADD COLUMN IF NOT EXISTS "auto_resolve_minutes" integer;
--> statement-breakpoint

ALTER TABLE "conversations"
  ADD COLUMN IF NOT EXISTS "last_customer_message_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "last_agent_message_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "snooze_wake_reason" text;
