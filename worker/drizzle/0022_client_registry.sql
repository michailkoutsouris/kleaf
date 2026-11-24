CREATE TABLE "client_registry_entries" (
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
	"vehicle_plate" text NOT NULL,
	"vehicle_public_id" text,
	"customer_public_id" text,
	"entry_type" text NOT NULL,
	"entered_at" bigint NOT NULL,
	"exited_at" bigint,
	"related_entity_type" text,
	"related_public_id" text,
	"invoice_public_id" text,
	"notes" text,
	"dcl_status" text,
	"dcl_id" text,
	"dcl_error" text,
	"dcl_submitted_at" bigint
);
--> statement-breakpoint
CREATE INDEX "client_registry_org" ON "client_registry_entries" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_registry_public" ON "client_registry_entries" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "client_registry_plate" ON "client_registry_entries" USING btree ("organization_id","vehicle_plate");--> statement-breakpoint
CREATE INDEX "client_registry_related" ON "client_registry_entries" USING btree ("organization_id","related_entity_type","related_public_id");