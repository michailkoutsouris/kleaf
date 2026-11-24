CREATE TABLE "agent_jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"conversation_id" text,
	"status" text NOT NULL,
	"instruction" text,
	"files" jsonb NOT NULL,
	"plan" jsonb,
	"result" jsonb,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "agent_jobs_org_user" ON "agent_jobs" USING btree ("organization_id","user_id","updated_at");