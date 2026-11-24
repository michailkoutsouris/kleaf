CREATE TABLE "locations" (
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
	"code" text,
	"type" text NOT NULL,
	"address" text,
	"city" text,
	"postal_code" text,
	"region" text,
	"country" text,
	"phone" text,
	"email" text,
	"notes" text,
	"is_default" boolean,
	"is_active" boolean
);
--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "inventory_stock_counts" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "personnel" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "products_services" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "register_closures" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "repair_orders" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "location_id" text;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "location_id" text;--> statement-breakpoint
CREATE INDEX "locations_org" ON "locations" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "locations_public" ON "locations" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "locations_name" ON "locations" USING btree ("organization_id","name");