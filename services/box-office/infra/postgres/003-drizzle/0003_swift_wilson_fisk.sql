ALTER TABLE "sections" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "tenant_id" uuid;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "owner_type" text DEFAULT 'platform' NOT NULL;--> statement-breakpoint
ALTER TABLE "venues" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;