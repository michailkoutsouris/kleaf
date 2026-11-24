CREATE TABLE "activity_log" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"actor_user_id" text,
	"actor_name" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_public_id" text,
	"entity_label" text,
	"before" jsonb,
	"after" jsonb,
	"client_mutation_id" text,
	"reversed_at" bigint,
	"reversed_by_user_id" text,
	"reversal_of_id" text
);
--> statement-breakpoint
CREATE INDEX "activity_log_org" ON "activity_log" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "activity_log_entity" ON "activity_log" USING btree ("organization_id","entity_type","entity_public_id");--> statement-breakpoint
CREATE INDEX "activity_log_actor" ON "activity_log" USING btree ("organization_id","actor_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "activity_log_cmid" ON "activity_log" USING btree ("organization_id","client_mutation_id","entity_public_id","action");