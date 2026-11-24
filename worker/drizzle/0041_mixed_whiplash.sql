CREATE TABLE "business_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by_user_id" text,
	"company_name" text,
	"tax_id" text,
	"tax_office" text,
	"gemi_number" text,
	"gemi_office" text,
	"business_profession" text,
	"street" text,
	"street_number" text,
	"city" text,
	"postal_code" text,
	"region" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "business_profile_org" ON "business_profile" USING btree ("organization_id");