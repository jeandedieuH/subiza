-- M10 follow-up: index foreign keys used by cascading workspace/contact/conversation deletion.
-- Composite workspace indexes cannot serve referential-action lookups by bare parent id;
-- without these indexes deleting a large test or GDPR workspace performs repeated sequential scans.

CREATE INDEX IF NOT EXISTS "agent_notifications_conversation_idx" ON "agent_notifications" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "agent_notifications_timeline_event_idx" ON "agent_notifications" USING btree ("timeline_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_conversation_idx" ON "ai_usage_ledger" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_timeline_event_idx" ON "ai_usage_ledger" USING btree ("timeline_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attachments_conversation_idx" ON "attachments" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attachments_timeline_event_idx" ON "attachments" USING btree ("timeline_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_identities_contact_idx" ON "contact_identities" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contact_notes_contact_idx" ON "contact_notes" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacts_company_idx" ON "contacts" USING btree ("company_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversation_read_states_conversation_idx" ON "conversation_read_states" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversations_contact_idx" ON "conversations" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversations_assignee_idx" ON "conversations" USING btree ("assignee_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversations_team_idx" ON "conversations" USING btree ("team_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "conversations_sla_policy_idx" ON "conversations" USING btree ("sla_policy_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "csat_ratings_contact_idx" ON "csat_ratings" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "csat_ratings_conversation_idx" ON "csat_ratings" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "email_thread_refs_conversation_idx" ON "email_thread_refs" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "external_thread_links_conversation_idx" ON "external_thread_links" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gdpr_requests_contact_idx" ON "gdpr_requests" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_articles_collection_idx" ON "kb_articles" USING btree ("collection_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_articles_source_idx" ON "kb_articles" USING btree ("source_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_chunk_embeddings_chunk_idx" ON "kb_chunk_embeddings" USING btree ("chunk_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_chunks_article_idx" ON "kb_chunks" USING btree ("article_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kb_collections_parent_idx" ON "kb_collections" USING btree ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_card_cache_conversation_idx" ON "live_card_cache" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_approvals_conversation_idx" ON "mcp_tool_approvals" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_approvals_request_event_idx" ON "mcp_tool_approvals" USING btree ("request_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_approvals_resolution_event_idx" ON "mcp_tool_approvals" USING btree ("resolution_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_approvals_server_idx" ON "mcp_tool_approvals" USING btree ("server_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mobile_devices_contact_idx" ON "mobile_devices" USING btree ("contact_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "team_members_team_idx" ON "team_members" USING btree ("team_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timeline_events_conversation_idx" ON "timeline_events" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timeline_events_reply_to_event_idx" ON "timeline_events" USING btree ("reply_to_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_messages_connection_idx" ON "whatsapp_messages" USING btree ("connection_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_messages_conversation_idx" ON "whatsapp_messages" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_messages_timeline_event_idx" ON "whatsapp_messages" USING btree ("timeline_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "whatsapp_templates_connection_idx" ON "whatsapp_templates" USING btree ("connection_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_conversation_idx" ON "workflow_runs" USING btree ("conversation_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_timeline_event_idx" ON "workflow_runs" USING btree ("timeline_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workflow_runs_workflow_idx" ON "workflow_runs" USING btree ("workflow_id");
