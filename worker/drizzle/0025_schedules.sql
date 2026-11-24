CREATE TABLE "report_schedules" (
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
	"kind" text NOT NULL,
	"saved_report_public_id" text,
	"name" text NOT NULL,
	"cadence" text NOT NULL,
	"day_of_week" integer,
	"day_of_month" integer,
	"hour_local" integer NOT NULL,
	"recipients" jsonb NOT NULL,
	"enabled" boolean NOT NULL,
	"last_run_at" bigint,
	"last_status" text,
	"last_error" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "report_schedules_org" ON "report_schedules" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "report_schedules_public" ON "report_schedules" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "report_schedules_enabled" ON "report_schedules" USING btree ("enabled");