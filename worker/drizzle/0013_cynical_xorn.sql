CREATE TABLE "credit_balances" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"allowance_millicredits" bigint DEFAULT 0,
	"topup_millicredits" bigint DEFAULT 0,
	"period_end" bigint,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "credit_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"kind" text NOT NULL,
	"millicredits" bigint NOT NULL,
	"balance_after" bigint,
	"source" text,
	"user_id" text,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "org_subscriptions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"plan" text NOT NULL,
	"status" text NOT NULL,
	"is_custom" boolean DEFAULT false,
	"seat_limit" integer,
	"org_limit" integer,
	"credit_allowance" integer,
	"features" jsonb,
	"price_cents" integer,
	"trial_ends_at" bigint,
	"current_period_start" bigint,
	"current_period_end" bigint,
	"cancel_at_period_end" boolean DEFAULT false,
	"polar_customer_id" text,
	"polar_subscription_id" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "credit_balances_org" ON "credit_balances" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "credit_ledger_org" ON "credit_ledger" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "org_subscriptions_org" ON "org_subscriptions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "org_subscriptions_polar_sub" ON "org_subscriptions" USING btree ("polar_subscription_id");--> statement-breakpoint
CREATE INDEX "org_subscriptions_status" ON "org_subscriptions" USING btree ("status");