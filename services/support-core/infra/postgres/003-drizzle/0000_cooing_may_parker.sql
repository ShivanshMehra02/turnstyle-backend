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
CREATE TABLE "buyers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"auth_id" text NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "buyers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"auth_id" text NOT NULL,
	"role" text DEFAULT 'agent' NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"author_kind" text NOT NULL,
	"author_user_id" uuid,
	"author_buyer_id" uuid,
	"author_service" text,
	"body" text NOT NULL,
	"is_internal" text DEFAULT 'false' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_comments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ticket_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"ticket_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_user_id" uuid,
	"actor_service" text,
	"from_status" text,
	"to_status" text,
	"correlation_id" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ticket_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"public_id" text NOT NULL,
	"category" text NOT NULL,
	"severity" text DEFAULT 'normal' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"filed_by_kind" text NOT NULL,
	"filed_by_user_id" uuid,
	"filed_by_service" text,
	"related_order_id" uuid,
	"related_payment_intent_id" text,
	"related_buyer_id" uuid,
	"assigned_user_id" uuid,
	"sla_ack_due_at" timestamp with time zone,
	"sla_resolve_due_at" timestamp with time zone,
	"acked_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tickets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_comments" ADD CONSTRAINT "ticket_comments_author_buyer_id_buyers_id_fk" FOREIGN KEY ("author_buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_ticket_id_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."tickets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_events" ADD CONSTRAINT "ticket_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_filed_by_user_id_users_id_fk" FOREIGN KEY ("filed_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_related_buyer_id_buyers_id_fk" FOREIGN KEY ("related_buyer_id") REFERENCES "public"."buyers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_assigned_user_id_users_id_fk" FOREIGN KEY ("assigned_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tenants_name_idx" ON "tenants" USING btree ("name");--> statement-breakpoint
CREATE INDEX "tenants_status_idx" ON "tenants" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_email_idx" ON "buyers" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "buyers_auth_id_idx" ON "buyers" USING btree ("auth_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_tenant_email_idx" ON "users" USING btree ("tenant_id","email");--> statement-breakpoint
CREATE UNIQUE INDEX "users_auth_id_idx" ON "users" USING btree ("auth_id");--> statement-breakpoint
CREATE INDEX "users_tenant_id_idx" ON "users" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "users_role_idx" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "ticket_comments_ticket_id_idx" ON "ticket_comments" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "ticket_comments_tenant_id_idx" ON "ticket_comments" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ticket_events_ticket_id_idx" ON "ticket_events" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX "ticket_events_tenant_id_idx" ON "ticket_events" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "ticket_events_event_type_idx" ON "ticket_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "ticket_events_correlation_id_idx" ON "ticket_events" USING btree ("correlation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tickets_tenant_public_id_idx" ON "tickets" USING btree ("tenant_id","public_id");--> statement-breakpoint
CREATE INDEX "tickets_tenant_id_idx" ON "tickets" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "tickets_status_idx" ON "tickets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "tickets_category_idx" ON "tickets" USING btree ("category");--> statement-breakpoint
CREATE INDEX "tickets_assigned_user_id_idx" ON "tickets" USING btree ("assigned_user_id");--> statement-breakpoint
CREATE INDEX "tickets_related_order_id_idx" ON "tickets" USING btree ("related_order_id");--> statement-breakpoint
CREATE INDEX "tickets_sla_resolve_due_at_idx" ON "tickets" USING btree ("sla_resolve_due_at");--> statement-breakpoint
CREATE POLICY "tenants_owner_access" ON "tenants" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "tenants_authenticated_access" ON "tenants" AS PERMISSIVE FOR ALL TO "authenticated" USING (id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "tenants_system_access" ON "tenants" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (id = auth.get_tenant_id()) WITH CHECK (id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "buyers_owner_access" ON "buyers" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "buyers_system_access" ON "buyers" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "users_owner_access" ON "users" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "users_authenticated_access" ON "users" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "users_system_access" ON "users" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "ticket_comments_owner_access" ON "ticket_comments" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "ticket_comments_authenticated_access" ON "ticket_comments" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "ticket_comments_system_access" ON "ticket_comments" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "ticket_events_owner_access" ON "ticket_events" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "ticket_events_authenticated_access" ON "ticket_events" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "ticket_events_system_access" ON "ticket_events" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());--> statement-breakpoint
CREATE POLICY "tickets_owner_access" ON "tickets" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "tickets_authenticated_access" ON "tickets" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "tickets_system_access" ON "tickets" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());