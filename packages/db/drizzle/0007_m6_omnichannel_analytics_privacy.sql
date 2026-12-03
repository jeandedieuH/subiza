CREATE TABLE "analytics_hourly_metrics" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"bucket_hour" timestamp with time zone NOT NULL,"channel" text DEFAULT 'all' NOT NULL,"conversations_opened" integer DEFAULT 0 NOT NULL,"conversations_resolved" integer DEFAULT 0 NOT NULL,"ai_deflected" integer DEFAULT 0 NOT NULL,"human_escalated" integer DEFAULT 0 NOT NULL,"frt_sum_ms" bigint DEFAULT 0 NOT NULL,"frt_count" integer DEFAULT 0 NOT NULL,"res_sum_ms" bigint DEFAULT 0 NOT NULL,"res_count" integer DEFAULT 0 NOT NULL,"sla_met_count" integer DEFAULT 0 NOT NULL,"sla_breach_count" integer DEFAULT 0 NOT NULL,"ai_tokens_total" integer DEFAULT 0 NOT NULL,"ai_cost_usd_sum" double precision DEFAULT 0 NOT NULL,"csat_sum" integer DEFAULT 0 NOT NULL,"csat_count" integer DEFAULT 0 NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "analytics_daily_metrics" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"bucket_day" timestamp with time zone NOT NULL,"channel" text DEFAULT 'all' NOT NULL,"conversations_opened" integer DEFAULT 0 NOT NULL,"conversations_resolved" integer DEFAULT 0 NOT NULL,"ai_deflected" integer DEFAULT 0 NOT NULL,"human_escalated" integer DEFAULT 0 NOT NULL,"frt_sum_ms" bigint DEFAULT 0 NOT NULL,"frt_count" integer DEFAULT 0 NOT NULL,"res_sum_ms" bigint DEFAULT 0 NOT NULL,"res_count" integer DEFAULT 0 NOT NULL,"sla_met_count" integer DEFAULT 0 NOT NULL,"sla_breach_count" integer DEFAULT 0 NOT NULL,"ai_tokens_total" integer DEFAULT 0 NOT NULL,"ai_cost_usd_sum" double precision DEFAULT 0 NOT NULL,"csat_sum" integer DEFAULT 0 NOT NULL,"csat_count" integer DEFAULT 0 NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "analytics_rollup_state" ("workspace_id" uuid PRIMARY KEY NOT NULL,"last_run_at" timestamp with time zone DEFAULT now() NOT NULL,"last_source_at" timestamp with time zone DEFAULT now() NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "whatsapp_templates" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"connection_id" uuid NOT NULL,"name" text NOT NULL,"language" text DEFAULT 'en_US' NOT NULL,"category" text DEFAULT 'utility' NOT NULL,"status" text DEFAULT 'unknown' NOT NULL,"body_text" text DEFAULT '' NOT NULL,"components_json" jsonb DEFAULT '[]'::jsonb NOT NULL,"variables_text" text[] DEFAULT '{}'::text[] NOT NULL,"last_synced_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "whatsapp_messages" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"connection_id" uuid NOT NULL,"conversation_id" uuid NOT NULL,"timeline_event_id" uuid,"direction" text NOT NULL,"wa_message_id" text,"message_type" text DEFAULT 'text' NOT NULL,"media_id" text,"status" text DEFAULT 'received' NOT NULL,"template_name" text,"error" text,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "proactive_widget_triggers" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"name" text NOT NULL,"enabled" boolean DEFAULT true NOT NULL,"priority" integer DEFAULT 100 NOT NULL,"rules_json" jsonb DEFAULT '{}'::jsonb NOT NULL,"message_markdown" text NOT NULL,"delay_seconds" integer DEFAULT 0 NOT NULL,"once_per_contact" boolean DEFAULT true NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "mobile_devices" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"contact_id" uuid NOT NULL,"platform" text NOT NULL,"push_token" text NOT NULL,"app_version" text,"locale" text,"timezone" text,"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "csat_ratings" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"conversation_id" uuid NOT NULL,"contact_id" uuid NOT NULL,"score" integer NOT NULL,"comment" text,"channel" text NOT NULL,"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,"created_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE "gdpr_requests" ("id" uuid PRIMARY KEY NOT NULL,"workspace_id" uuid NOT NULL,"contact_id" uuid NOT NULL,"request_type" text NOT NULL,"status" text DEFAULT 'pending' NOT NULL,"requested_by_user_id" uuid,"payload_json" jsonb DEFAULT '{}'::jsonb NOT NULL,"error" text,"completed_at" timestamp with time zone,"created_at" timestamp with time zone DEFAULT now() NOT NULL,"updated_at" timestamp with time zone DEFAULT now() NOT NULL);
--> statement-breakpoint
ALTER TABLE "analytics_hourly_metrics" ADD CONSTRAINT "analytics_hourly_metrics_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "analytics_daily_metrics" ADD CONSTRAINT "analytics_daily_metrics_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "analytics_rollup_state" ADD CONSTRAINT "analytics_rollup_state_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_templates" ADD CONSTRAINT "whatsapp_templates_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."channel_connections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."channel_connections"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "whatsapp_messages" ADD CONSTRAINT "whatsapp_messages_timeline_event_id_fk" FOREIGN KEY ("timeline_event_id") REFERENCES "public"."timeline_events"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "proactive_widget_triggers" ADD CONSTRAINT "proactive_widget_triggers_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "mobile_devices" ADD CONSTRAINT "mobile_devices_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "csat_ratings" ADD CONSTRAINT "csat_ratings_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "csat_ratings" ADD CONSTRAINT "csat_ratings_conversation_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "csat_ratings" ADD CONSTRAINT "csat_ratings_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "gdpr_requests" ADD CONSTRAINT "gdpr_requests_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "gdpr_requests" ADD CONSTRAINT "gdpr_requests_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "gdpr_requests" ADD CONSTRAINT "gdpr_requests_requested_by_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_hourly_workspace_bucket_channel_uidx" ON "analytics_hourly_metrics" USING btree ("workspace_id","bucket_hour","channel");
--> statement-breakpoint
CREATE INDEX "analytics_hourly_workspace_bucket_idx" ON "analytics_hourly_metrics" USING btree ("workspace_id","bucket_hour");
--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_daily_workspace_bucket_channel_uidx" ON "analytics_daily_metrics" USING btree ("workspace_id","bucket_day","channel");
--> statement-breakpoint
CREATE INDEX "analytics_daily_workspace_bucket_idx" ON "analytics_daily_metrics" USING btree ("workspace_id","bucket_day");
--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_templates_conn_name_lang_uidx" ON "whatsapp_templates" USING btree ("workspace_id","connection_id","name","language");
--> statement-breakpoint
CREATE INDEX "whatsapp_templates_workspace_connection_idx" ON "whatsapp_templates" USING btree ("workspace_id","connection_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_messages_conn_wa_id_uidx" ON "whatsapp_messages" USING btree ("workspace_id","connection_id","wa_message_id");
--> statement-breakpoint
CREATE INDEX "whatsapp_messages_workspace_conversation_idx" ON "whatsapp_messages" USING btree ("workspace_id","conversation_id");
--> statement-breakpoint
CREATE INDEX "whatsapp_messages_workspace_direction_created_idx" ON "whatsapp_messages" USING btree ("workspace_id","direction","created_at");
--> statement-breakpoint
CREATE INDEX "proactive_triggers_workspace_enabled_idx" ON "proactive_widget_triggers" USING btree ("workspace_id","enabled");
--> statement-breakpoint
CREATE UNIQUE INDEX "mobile_devices_workspace_platform_token_uidx" ON "mobile_devices" USING btree ("workspace_id","platform","push_token");
--> statement-breakpoint
CREATE INDEX "mobile_devices_workspace_contact_idx" ON "mobile_devices" USING btree ("workspace_id","contact_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "csat_workspace_conversation_contact_uidx" ON "csat_ratings" USING btree ("workspace_id","conversation_id","contact_id");
--> statement-breakpoint
CREATE INDEX "csat_workspace_submitted_idx" ON "csat_ratings" USING btree ("workspace_id","submitted_at");
--> statement-breakpoint
CREATE INDEX "csat_workspace_contact_idx" ON "csat_ratings" USING btree ("workspace_id","contact_id");
--> statement-breakpoint
CREATE INDEX "gdpr_requests_workspace_contact_idx" ON "gdpr_requests" USING btree ("workspace_id","contact_id");
--> statement-breakpoint
CREATE INDEX "gdpr_requests_workspace_status_idx" ON "gdpr_requests" USING btree ("workspace_id","status");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "analytics_hourly_metrics", "analytics_daily_metrics", "analytics_rollup_state", "whatsapp_templates", "whatsapp_messages", "proactive_widget_triggers", "mobile_devices", "csat_ratings", "gdpr_requests" TO subiza_app;
--> statement-breakpoint
DO $$
DECLARE
  tenant_table text;
  policy_name text;
BEGIN
  FOREACH tenant_table IN ARRAY ARRAY[
    'analytics_hourly_metrics',
    'analytics_daily_metrics',
    'analytics_rollup_state',
    'whatsapp_templates',
    'whatsapp_messages',
    'proactive_widget_triggers',
    'mobile_devices',
    'csat_ratings',
    'gdpr_requests'
  ]
  LOOP
    policy_name := replace(tenant_table, '_metrics', '') || '_isolation';
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tenant_table);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)',
      policy_name,
      tenant_table
    );
  END LOOP;
END
$$;
