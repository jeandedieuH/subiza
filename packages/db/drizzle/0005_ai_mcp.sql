CREATE TABLE "ai_agents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text DEFAULT 'Subiza AI' NOT NULL,
	"autonomy_mode" text DEFAULT 'copilot_only' NOT NULL,
	"router_model" text NOT NULL,
	"agent_model" text NOT NULL,
	"copilot_model" text NOT NULL,
	"confidence_threshold" double precision DEFAULT 0.75 NOT NULL,
	"system_prompt" text DEFAULT '' NOT NULL,
	"pii_redaction_enabled" boolean DEFAULT true NOT NULL,
	"topic_rules_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_usage_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid,
	"timeline_event_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"tier" text NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cached_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_servers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"transport" text DEFAULT 'streamable_http' NOT NULL,
	"endpoint_url" text NOT NULL,
	"auth_headers_encrypted" text,
	"tool_policies_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"arg_guardrails_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"tools_cache_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"health_status" text DEFAULT 'unknown' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mcp_tool_approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"server_id" uuid NOT NULL,
	"request_event_id" uuid,
	"resolution_event_id" uuid,
	"tool_name" text NOT NULL,
	"arguments_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"approved_arguments_json" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"result_json" jsonb,
	"error" text,
	"resolved_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "ai_agents" ADD CONSTRAINT "ai_agents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD CONSTRAINT "ai_usage_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD CONSTRAINT "ai_usage_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD CONSTRAINT "ai_usage_timeline_event_id_timeline_events_id_fk" FOREIGN KEY ("timeline_event_id") REFERENCES "public"."timeline_events"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_server_id_mcp_servers_id_fk" FOREIGN KEY ("server_id") REFERENCES "public"."mcp_servers"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_request_event_id_timeline_events_id_fk" FOREIGN KEY ("request_event_id") REFERENCES "public"."timeline_events"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_resolution_event_id_timeline_events_id_fk" FOREIGN KEY ("resolution_event_id") REFERENCES "public"."timeline_events"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ADD CONSTRAINT "mcp_approvals_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "ai_agents_workspace_idx" ON "ai_agents" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "ai_usage_workspace_created_idx" ON "ai_usage_ledger" USING btree ("workspace_id","created_at");
--> statement-breakpoint
CREATE INDEX "ai_usage_workspace_conversation_idx" ON "ai_usage_ledger" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "mcp_servers_workspace_idx" ON "mcp_servers" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "mcp_approvals_workspace_status_idx" ON "mcp_tool_approvals" USING btree ("workspace_id","status");
--> statement-breakpoint
CREATE INDEX "mcp_approvals_workspace_conversation_idx" ON "mcp_tool_approvals" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ai_agents", "ai_usage_ledger", "mcp_servers", "mcp_tool_approvals" TO subiza_app;
--> statement-breakpoint
ALTER TABLE "ai_agents" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_agents" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_agents_isolation ON "ai_agents"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY ai_usage_ledger_isolation ON "ai_usage_ledger"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "mcp_servers" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mcp_servers" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY mcp_servers_isolation ON "mcp_servers"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mcp_tool_approvals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY mcp_tool_approvals_isolation ON "mcp_tool_approvals"
  USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
