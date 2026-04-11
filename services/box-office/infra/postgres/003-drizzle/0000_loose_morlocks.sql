CREATE TABLE "buyers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"auth_id" text NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "buyers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "event_tier_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"tier_id" uuid NOT NULL,
	"section_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_tier_sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "event_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"price_cents" bigint NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"ga_capacity" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "event_tiers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"sales_open_at" timestamp with time zone,
	"sales_close_at" timestamp with time zone,
	"currency" text DEFAULT 'USD' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"venue_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"capacity" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "venues" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"country" text NOT NULL,
	"timezone" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "venues" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"tier_id" uuid NOT NULL,
	"seat_ids" jsonb,
	"ga_quantity" integer,
	"unit_price_cents" bigint NOT NULL,
	"quantity" integer NOT NULL,
	"line_total_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "order_saga_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"attempt_n" integer NOT NULL,
	"actor" text NOT NULL,
	"correlation_id" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "order_saga_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"fee_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"payment_intent_id" text,
	"holds_expire_at" timestamp with time zone,
	"payment_deadline_at" timestamp with time zone,
	"last_saga_attempt" integer DEFAULT 0 NOT NULL,
	"saga_context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payment_webhook_inbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"delivery_id" text NOT NULL,
	"payment_intent_id" text,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"signature" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"processing_error" text
);
--> statement-breakpoint
ALTER TABLE "payment_webhook_inbox" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_tier_sections" ADD CONSTRAINT "event_tier_sections_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tier_sections" ADD CONSTRAINT "event_tier_sections_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tier_sections" ADD CONSTRAINT "event_tier_sections_tier_id_event_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."event_tiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tier_sections" ADD CONSTRAINT "event_tier_sections_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tiers" ADD CONSTRAINT "event_tiers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_tiers" ADD CONSTRAINT "event_tiers_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sections" ADD CONSTRAINT "sections_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_tier_id_event_tiers_id_fk" FOREIGN KEY ("tier_id") REFERENCES "public"."event_tiers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_saga_events" ADD CONSTRAINT "order_saga_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_saga_events" ADD CONSTRAINT "order_saga_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_buyers_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_email_idx" ON "buyers" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_auth_id_idx" ON "buyers" USING btree ("auth_id");--> statement-breakpoint
CREATE INDEX "buyers_synced_at_idx" ON "buyers" USING btree ("synced_at");--> statement-breakpoint
CREATE UNIQUE INDEX "event_tier_sections_event_section_idx" ON "event_tier_sections" USING btree ("event_id","section_id");--> statement-breakpoint
CREATE INDEX "event_tier_sections_tier_id_idx" ON "event_tier_sections" USING btree ("tier_id");--> statement-breakpoint
CREATE INDEX "event_tier_sections_tenant_id_idx" ON "event_tier_sections" USING btree ("tenant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "event_tiers_event_name_idx" ON "event_tiers" USING btree ("event_id","name");--> statement-breakpoint
CREATE INDEX "event_tiers_tenant_id_idx" ON "event_tiers" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "event_tiers_event_id_idx" ON "event_tiers" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "events_tenant_slug_idx" ON "events" USING btree ("tenant_id","slug");--> statement-breakpoint
CREATE INDEX "events_tenant_id_idx" ON "events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "events_venue_id_idx" ON "events" USING btree ("venue_id");--> statement-breakpoint
CREATE INDEX "events_status_idx" ON "events" USING btree ("status");--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" USING btree ("starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tenants_name_idx" ON "tenants" USING btree ("name");--> statement-breakpoint
CREATE INDEX "tenants_status_idx" ON "tenants" USING btree ("status");--> statement-breakpoint
CREATE INDEX "sections_venue_id_idx" ON "sections" USING btree ("venue_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sections_venue_name_idx" ON "sections" USING btree ("venue_id","name");--> statement-breakpoint
CREATE UNIQUE INDEX "venues_slug_idx" ON "venues" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "venues_city_idx" ON "venues" USING btree ("city");--> statement-breakpoint
CREATE INDEX "order_items_order_id_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_items_tier_id_idx" ON "order_items" USING btree ("tier_id");--> statement-breakpoint
CREATE INDEX "order_items_tenant_id_idx" ON "order_items" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "order_saga_events_order_id_idx" ON "order_saga_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_saga_events_tenant_id_idx" ON "order_saga_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "order_saga_events_correlation_id_idx" ON "order_saga_events" USING btree ("correlation_id");--> statement-breakpoint
CREATE INDEX "orders_tenant_id_idx" ON "orders" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "orders_event_id_idx" ON "orders" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "orders_buyer_id_idx" ON "orders" USING btree ("buyer_id");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "orders_payment_intent_id_idx" ON "orders" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "orders_holds_expire_at_idx" ON "orders" USING btree ("holds_expire_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_inbox_delivery_id_idx" ON "payment_webhook_inbox" USING btree ("delivery_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_inbox_intent_id_idx" ON "payment_webhook_inbox" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "payment_webhook_inbox_processed_at_idx" ON "payment_webhook_inbox" USING btree ("processed_at");--> statement-breakpoint
CREATE POLICY "buyers_owner_access" ON "buyers" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "buyers_self_access" ON "buyers" AS PERMISSIVE FOR SELECT TO "authenticated" USING (auth_id = auth.get_user_id()::text);--> statement-breakpoint
CREATE POLICY "buyers_system_access" ON "buyers" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "event_tier_sections_owner_access" ON "event_tier_sections" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "event_tier_sections_authenticated_access" ON "event_tier_sections" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "event_tier_sections_system_access" ON "event_tier_sections" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "event_tiers_owner_access" ON "event_tiers" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "event_tiers_authenticated_access" ON "event_tiers" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "event_tiers_system_access" ON "event_tiers" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "events_owner_access" ON "events" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "events_authenticated_access" ON "events" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "events_system_access" ON "events" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "tenants_owner_access" ON "tenants" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "tenants_authenticated_access" ON "tenants" AS PERMISSIVE FOR ALL TO "authenticated" USING (id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "tenants_system_access" ON "tenants" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (id = auth.get_tenant_id()) WITH CHECK (id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "sections_owner_access" ON "sections" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "sections_authenticated_read" ON "sections" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "sections_system_access" ON "sections" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "venues_owner_access" ON "venues" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "venues_authenticated_read" ON "venues" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "venues_system_access" ON "venues" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "order_items_owner_access" ON "order_items" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "order_items_authenticated_access" ON "order_items" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "order_items_system_access" ON "order_items" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "order_saga_events_owner_access" ON "order_saga_events" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "order_saga_events_authenticated_access" ON "order_saga_events" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "order_saga_events_system_access" ON "order_saga_events" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "orders_owner_access" ON "orders" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "orders_authenticated_access" ON "orders" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "orders_system_access" ON "orders" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "payment_webhook_inbox_owner_access" ON "payment_webhook_inbox" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "payment_webhook_inbox_system_access" ON "payment_webhook_inbox" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (true) WITH CHECK (true);