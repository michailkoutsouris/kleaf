CREATE TABLE "saved_reports" (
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
	"config" jsonb NOT NULL,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "saved_reports_org" ON "saved_reports" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_reports_public" ON "saved_reports" USING btree ("organization_id","public_id");