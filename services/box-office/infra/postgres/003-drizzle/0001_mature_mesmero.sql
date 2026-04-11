CREATE TABLE "idempotency_keys" (
	"tenant_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_tenant_id_scope_key_pk" PRIMARY KEY("tenant_id","scope","key")
);
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payment_webhook_inbox" ADD COLUMN "tenant_id" uuid;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idempotency_keys_created_at_idx" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "payment_webhook_inbox_tenant_id_idx" ON "payment_webhook_inbox" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "idempotency_keys_owner_access" ON "idempotency_keys" AS PERMISSIVE FOR ALL TO "nucleus_owner" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "idempotency_keys_authenticated_access" ON "idempotency_keys" AS PERMISSIVE FOR ALL TO "authenticated" USING (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id()))) WITH CHECK (tenant_id = any (select * from auth.user_tenant_ids(auth.get_user_id())));--> statement-breakpoint
CREATE POLICY "idempotency_keys_system_access" ON "idempotency_keys" AS PERMISSIVE FOR ALL TO "nucleus_services" USING (tenant_id = auth.get_tenant_id()) WITH CHECK (tenant_id = auth.get_tenant_id());