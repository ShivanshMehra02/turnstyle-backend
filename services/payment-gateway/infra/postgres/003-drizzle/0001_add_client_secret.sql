-- Adds payment_intents.client_secret. New column is NOT NULL because the
-- column is generated at row creation time inside POST /v1/payment_intents.
-- Existing rows in dev are wiped by `bun db:setup` so a backfill is not
-- needed; if a non-dev backfill is ever required, do it before adding
-- the NOT NULL constraint.
ALTER TABLE "payment_intents" ADD COLUMN "client_secret" text NOT NULL DEFAULT '';
ALTER TABLE "payment_intents" ALTER COLUMN "client_secret" DROP DEFAULT;
