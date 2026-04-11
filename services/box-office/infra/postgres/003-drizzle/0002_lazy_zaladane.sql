ALTER TABLE "orders" ADD COLUMN "webhook_processed_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_webhook_inbox" ADD COLUMN "provider_seq" bigint;