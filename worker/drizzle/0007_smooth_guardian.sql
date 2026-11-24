CREATE TABLE "recurring_expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"name" text NOT NULL,
	"supplier_id" text,
	"amount" numeric(14, 2) NOT NULL,
	"cadence" text NOT NULL,
	"next_due_date" text NOT NULL,
	"is_active" boolean,
	"notes" text
);
--> statement-breakpoint
CREATE INDEX "recurring_expenses_org" ON "recurring_expenses" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recurring_expenses_public" ON "recurring_expenses" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "recurring_expenses_next_due" ON "recurring_expenses" USING btree ("organization_id","next_due_date");