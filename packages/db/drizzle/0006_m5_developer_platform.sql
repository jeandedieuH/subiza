CREATE TABLE "api_keys" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"created_by_user_id" uuid,"name" text NOT NULL,"key_prefix" text NOT NULL,"key_hash" text NOT NULL UNIQUE,"scopes_json" jsonb DEFAULT '[]'::jsonb NOT NULL,"last_used_at" timestamp with time zone,"expires_at" timestamp with time zone,"revoked_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "webhook_endpoints" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"url" text NOT NULL,"events_text" text[] DEFAULT '{}'::text[] NOT NULL,"signing_secret_encrypted" text NOT NULL,"enabled" boolean DEFAULT true NOT NULL,"failure_count" integer DEFAULT 0 NOT NULL,"last_delivery_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"endpoint_id" uuid NOT NULL,"event_id" uuid NOT NULL,"event_type" text NOT NULL,"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,"status" text DEFAULT 'pending' NOT NULL,"attempt_count" integer DEFAULT 0 NOT NULL,"last_status_code" integer,"last_error" text,"next_retry_at" timestamp with time zone,"delivered_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "live_card_endpoints" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"name" text NOT NULL,"webhook_url" text NOT NULL,"signing_secret_encrypted" text NOT NULL,"cache_ttl_seconds" integer DEFAULT 60 NOT NULL,"timeout_ms" integer DEFAULT 3000 NOT NULL,"enabled" boolean DEFAULT true NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "live_card_cache" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"endpoint_id" uuid NOT NULL,"conversation_id" uuid NOT NULL,"payload_json" jsonb NOT NULL,"fetched_at" timestamp with time zone NOT NULL,"expires_at" timestamp with time zone NOT NULL,"stale_at" timestamp with time zone NOT NULL,"last_error" text,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "workflows" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"name" text NOT NULL,"trigger_type" text NOT NULL,"yaml_source" text NOT NULL,"definition_json" jsonb NOT NULL,"enabled" boolean DEFAULT true NOT NULL,"version" integer DEFAULT 1 NOT NULL,"created_by_user_id" uuid,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "workflow_runs" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"workflow_id" uuid NOT NULL,"trigger_type" text NOT NULL,"conversation_id" uuid,"timeline_event_id" uuid,"status" text DEFAULT 'running' NOT NULL,"action_results_json" jsonb DEFAULT '[]'::jsonb NOT NULL,"error" text,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"completed_at" timestamp with time zone);
--> statement-breakpoint
CREATE TABLE "sla_policies" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"name" text NOT NULL,"conditions_json" jsonb,"targets_by_priority_json" jsonb NOT NULL,"business_hours_json" jsonb NOT NULL,"warning_threshold" integer DEFAULT 80 NOT NULL,"enabled" boolean DEFAULT true NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "macros" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"created_by_user_id" uuid,"title" text NOT NULL,"shortcut" text,"body_markdown" text DEFAULT '' NOT NULL,"actions_json" jsonb DEFAULT '[]'::jsonb NOT NULL,"visibility" text DEFAULT 'workspace' NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "external_thread_links" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"conversation_id" uuid NOT NULL,"provider" text NOT NULL,"external_id" text NOT NULL,"external_url" text,"status" text,"meta_json" jsonb DEFAULT '{}'::jsonb NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ADD CONSTRAINT "webhook_endpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_endpoint_id_webhook_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."webhook_endpoints"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "live_card_endpoints" ADD CONSTRAINT "live_card_endpoints_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "live_card_cache" ADD CONSTRAINT "live_card_cache_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "live_card_cache" ADD CONSTRAINT "live_card_cache_endpoint_id_live_card_endpoints_id_fk" FOREIGN KEY ("endpoint_id") REFERENCES "public"."live_card_endpoints"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "live_card_cache" ADD CONSTRAINT "live_card_cache_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."workflows"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_timeline_event_id_timeline_events_id_fk" FOREIGN KEY ("timeline_event_id") REFERENCES "public"."timeline_events"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "macros" ADD CONSTRAINT "macros_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "macros" ADD CONSTRAINT "macros_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_thread_links" ADD CONSTRAINT "external_thread_links_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "external_thread_links" ADD CONSTRAINT "external_thread_links_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_sla_policy_id_sla_policies_id_fk" FOREIGN KEY ("sla_policy_id") REFERENCES "public"."sla_policies"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "api_keys_workspace_idx" ON "api_keys" USING btree ("workspace_id");
--> statement-breakpoint
CREATE INDEX "api_keys_key_hash_idx" ON "api_keys" USING btree ("key_hash");
--> statement-breakpoint
CREATE INDEX "webhook_endpoints_workspace_enabled_idx" ON "webhook_endpoints" USING btree ("workspace_id","enabled");
--> statement-breakpoint
CREATE INDEX "webhook_deliveries_workspace_status_idx" ON "webhook_deliveries" USING btree ("workspace_id","status");
--> statement-breakpoint
CREATE INDEX "webhook_deliveries_workspace_endpoint_idx" ON "webhook_deliveries" USING btree ("workspace_id","endpoint_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_deliveries_endpoint_event_uidx" ON "webhook_deliveries" USING btree ("endpoint_id","event_id");
--> statement-breakpoint
CREATE INDEX "live_card_endpoints_workspace_enabled_idx" ON "live_card_endpoints" USING btree ("workspace_id","enabled");
--> statement-breakpoint
CREATE UNIQUE INDEX "live_card_cache_endpoint_conversation_uidx" ON "live_card_cache" USING btree ("endpoint_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "live_card_cache_workspace_conversation_idx" ON "live_card_cache" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "workflows_workspace_trigger_enabled_idx" ON "workflows" USING btree ("workspace_id","trigger_type","enabled");
--> statement-breakpoint
CREATE INDEX "workflow_runs_workspace_created_idx" ON "workflow_runs" USING btree ("workspace_id","created_at");
--> statement-breakpoint
CREATE INDEX "workflow_runs_workspace_conversation_idx" ON "workflow_runs" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "sla_policies_workspace_enabled_idx" ON "sla_policies" USING btree ("workspace_id","enabled");
--> statement-breakpoint
CREATE INDEX "macros_workspace_visibility_idx" ON "macros" USING btree ("workspace_id","visibility");
--> statement-breakpoint
CREATE UNIQUE INDEX "macros_workspace_shortcut_uidx" ON "macros" USING btree ("workspace_id","shortcut");
--> statement-breakpoint
CREATE UNIQUE INDEX "external_thread_links_workspace_provider_external_uidx" ON "external_thread_links" USING btree ("workspace_id","provider","external_id");
--> statement-breakpoint
CREATE INDEX "external_thread_links_workspace_conversation_idx" ON "external_thread_links" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "api_keys", "webhook_endpoints", "webhook_deliveries", "live_card_endpoints", "live_card_cache", "workflows", "workflow_runs", "sla_policies", "macros", "external_thread_links" TO subiza_app;
--> statement-breakpoint
ALTER TABLE "api_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "api_keys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY api_keys_isolation ON "api_keys" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "webhook_endpoints" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "webhook_endpoints" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY webhook_endpoints_isolation ON "webhook_endpoints" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "webhook_deliveries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY webhook_deliveries_isolation ON "webhook_deliveries" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "live_card_endpoints" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "live_card_endpoints" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY live_card_endpoints_isolation ON "live_card_endpoints" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "live_card_cache" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "live_card_cache" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY live_card_cache_isolation ON "live_card_cache" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "workflows" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workflows" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workflows_isolation ON "workflows" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "workflow_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workflow_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY workflow_runs_isolation ON "workflow_runs" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "sla_policies" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sla_policies" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY sla_policies_isolation ON "sla_policies" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "macros" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "macros" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY macros_isolation ON "macros" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
--> statement-breakpoint
ALTER TABLE "external_thread_links" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "external_thread_links" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY external_thread_links_isolation ON "external_thread_links" USING (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting('app.workspace_id', true), '')::uuid);
