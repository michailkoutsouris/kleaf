CREATE TABLE "lead_activities" (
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
	"lead_public_id" text NOT NULL,
	"kind" text NOT NULL,
	"body" text,
	"happened_at" bigint NOT NULL,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "leads" (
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
	"title" text NOT NULL,
	"contact_name" text,
	"company_name" text,
	"phone" text,
	"email" text,
	"source" text,
	"stage" text NOT NULL,
	"value_estimate" numeric(14, 2),
	"customer_public_id" text,
	"quote_public_id" text,
	"next_follow_up_at" text,
	"won_at" bigint,
	"lost_at" bigint,
	"lost_reason" text,
	"notes" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "lead_act_org" ON "lead_activities" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lead_act_public" ON "lead_activities" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "lead_act_lead" ON "lead_activities" USING btree ("organization_id","lead_public_id");--> statement-breakpoint
CREATE INDEX "leads_org" ON "leads" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_public" ON "leads" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "leads_stage" ON "leads" USING btree ("organization_id","stage");--> statement-breakpoint
CREATE INDEX "leads_followup" ON "leads" USING btree ("organization_id","next_follow_up_at");