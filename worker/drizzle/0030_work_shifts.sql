CREATE TABLE "work_shifts" (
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
	"personnel_public_id" text NOT NULL,
	"date" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"break_minutes" integer,
	"hours" double precision NOT NULL,
	"notes" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "work_shifts_org" ON "work_shifts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "work_shifts_public" ON "work_shifts" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "work_shifts_person" ON "work_shifts" USING btree ("organization_id","personnel_public_id","date");--> statement-breakpoint
CREATE INDEX "work_shifts_date" ON "work_shifts" USING btree ("organization_id","date");