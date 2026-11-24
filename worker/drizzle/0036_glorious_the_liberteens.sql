CREATE TABLE "external_intents" (
	"id" text PRIMARY KEY NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" text NOT NULL,
	"operation" text NOT NULL,
	"provider" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text NOT NULL,
	"request_hash" text NOT NULL,
	"provider_idempotency_key" text NOT NULL,
	"provider_request_id" text,
	"provider_result_id" text,
	"actor_user_id" text,
	"lease_owner" text,
	"lease_expires_at" bigint,
	"attempts" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"last_error_code" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "external_intents_identity" ON "external_intents" USING btree ("scope_type","scope_id","provider","operation","idempotency_key");--> statement-breakpoint
CREATE INDEX "external_intents_status" ON "external_intents" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "external_intents_lease" ON "external_intents" USING btree ("lease_expires_at");--> statement-breakpoint
ALTER TABLE "external_intents"
  ADD CONSTRAINT "external_intents_scope_type_check"
  CHECK ("scope_type" IN ('organization', 'user'));--> statement-breakpoint
ALTER TABLE "external_intents"
  ADD CONSTRAINT "external_intents_status_check"
  CHECK ("status" IN ('requested', 'pending', 'confirmed', 'failed', 'unknown_reconcile'));--> statement-breakpoint
SELECT korvin_refresh_sync_feed_triggers();--> statement-breakpoint
SELECT korvin_assert_sync_feed_coverage();
