CREATE TABLE "channel_connections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"name" text NOT NULL,
	"config_encrypted" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"metadata_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_health_check_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_thread_refs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"message_id_header" text NOT NULL,
	"in_reply_to" text,
	"references_headers" text[] DEFAULT '{}'::text[] NOT NULL,
	"subject_normalized" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "channel_connections" ADD CONSTRAINT "channel_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "email_thread_refs" ADD CONSTRAINT "email_thread_refs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "email_thread_refs" ADD CONSTRAINT "email_thread_refs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "channel_connections_workspace_provider_idx" ON "channel_connections" USING btree ("workspace_id","provider");
--> statement-breakpoint
CREATE UNIQUE INDEX "email_thread_refs_workspace_message_id_uidx" ON "email_thread_refs" USING btree ("workspace_id","message_id_header");
--> statement-breakpoint
CREATE INDEX "email_thread_refs_workspace_conv_idx" ON "email_thread_refs" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "channel_connections", "email_thread_refs" TO subiza_app;
--> statement-breakpoint
ALTER TABLE "channel_connections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "channel_connections" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY channel_connections_isolation ON "channel_connections"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "email_thread_refs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "email_thread_refs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY email_thread_refs_isolation ON "email_thread_refs"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
