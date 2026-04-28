CREATE TABLE IF NOT EXISTS "event_reschedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id"),
	"event_id" uuid NOT NULL REFERENCES "events"("id"),
	"status" text NOT NULL DEFAULT 'open',
	"previous_starts_at" timestamp with time zone NOT NULL,
	"previous_ends_at" timestamp with time zone NOT NULL,
	"previous_venue_id" uuid NOT NULL REFERENCES "venues"("id"),
	"new_starts_at" timestamp with time zone NOT NULL,
	"new_ends_at" timestamp with time zone NOT NULL,
	"new_venue_id" uuid NOT NULL REFERENCES "venues"("id"),
	"refund_deadline_at" timestamp with time zone NOT NULL,
	"refund_window_hours" integer NOT NULL,
	"fulfillment_version" integer,
	"tickets_revoked_fulfillment" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "event_reschedules_event_id_idx" ON "event_reschedules" ("event_id");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "reschedule_pending_until" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN IF NOT EXISTS "reschedule_refund_window_hours" integer DEFAULT 72 NOT NULL;
