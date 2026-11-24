CREATE TABLE "price_list_items" (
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
	"price_list_public_id" text NOT NULL,
	"catalog_item_public_id" text NOT NULL,
	"min_quantity" double precision NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_lists" (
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
	"adjustment_percent" numeric(7, 4),
	"notes" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "price_list_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "credit_limit" numeric(14, 2);--> statement-breakpoint
CREATE INDEX "pli_org" ON "price_list_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pli_public" ON "price_list_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "pli_list" ON "price_list_items" USING btree ("price_list_public_id");--> statement-breakpoint
CREATE INDEX "pli_list_item" ON "price_list_items" USING btree ("price_list_public_id","catalog_item_public_id");--> statement-breakpoint
CREATE INDEX "price_lists_org" ON "price_lists" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "price_lists_public" ON "price_lists" USING btree ("organization_id","public_id");