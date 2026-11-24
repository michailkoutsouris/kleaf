CREATE TABLE "enterprise_leads" (
	"id" text PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"company_name" text NOT NULL,
	"contact_name" text,
	"email" text NOT NULL,
	"phone" text,
	"message" text,
	"seats_estimate" integer,
	"orgs_estimate" integer,
	"status" text NOT NULL,
	"source" text,
	"assigned_to_user_id" text,
	"internal_notes" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint
);
--> statement-breakpoint
CREATE UNIQUE INDEX "enterprise_leads_public" ON "enterprise_leads" USING btree ("public_id");--> statement-breakpoint
CREATE INDEX "enterprise_leads_status" ON "enterprise_leads" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "enterprise_leads_email" ON "enterprise_leads" USING btree ("email");