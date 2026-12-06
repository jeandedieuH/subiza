-- M10: Omnichannel quoted replies and delivery/read receipts.
-- Channel providers remain text-backed in the core schema; new M10 values are
-- enforced by application-level shared constants to avoid disruptive enum migrations.

ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "reply_to_event_id" uuid REFERENCES "public"."timeline_events"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "delivery_status" text;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "delivered_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD COLUMN IF NOT EXISTS "read_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "timeline_events" DROP CONSTRAINT IF EXISTS "timeline_events_delivery_status_ck";
--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_delivery_status_ck"
  CHECK ("delivery_status" IS NULL OR "delivery_status" IN ('sent', 'delivered', 'read', 'failed'));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timeline_events_workspace_reply_to_idx"
  ON "timeline_events" USING btree ("workspace_id", "conversation_id", "reply_to_event_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "timeline_events_workspace_delivery_status_idx"
  ON "timeline_events" USING btree ("workspace_id", "delivery_status");
