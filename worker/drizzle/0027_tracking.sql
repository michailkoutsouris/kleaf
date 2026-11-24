CREATE TABLE "inventory_lots" (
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
	"inventory_item_id" text NOT NULL,
	"lot_number" text NOT NULL,
	"expiry_date" text,
	"quantity_received" double precision NOT NULL,
	"quantity_remaining" double precision NOT NULL,
	"received_at" bigint NOT NULL,
	"source_type" text,
	"source_id" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "inventory_serials" (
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
	"inventory_item_id" text NOT NULL,
	"serial_number" text NOT NULL,
	"status" text NOT NULL,
	"received_at" bigint NOT NULL,
	"source_type" text,
	"source_id" text,
	"sold_at" bigint,
	"sold_ref_type" text,
	"sold_ref_id" text,
	"warranty_months" integer,
	"warranty_until" text,
	"notes" text
);
--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "tracking_mode" text;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "warranty_months" integer;--> statement-breakpoint
ALTER TABLE "inventory_stock_movements" ADD COLUMN "tracking_detail" jsonb;--> statement-breakpoint
CREATE INDEX "inv_lots_org" ON "inventory_lots" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_lots_public" ON "inventory_lots" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_lots_item" ON "inventory_lots" USING btree ("organization_id","inventory_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_lots_number" ON "inventory_lots" USING btree ("organization_id","inventory_item_id","lot_number") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "inv_lots_expiry" ON "inventory_lots" USING btree ("organization_id","expiry_date");--> statement-breakpoint
CREATE INDEX "inv_serials_org" ON "inventory_serials" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_serials_public" ON "inventory_serials" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_serials_item" ON "inventory_serials" USING btree ("organization_id","inventory_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_serials_number" ON "inventory_serials" USING btree ("organization_id","inventory_item_id","serial_number") WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX "inv_serials_status" ON "inventory_serials" USING btree ("organization_id","status");