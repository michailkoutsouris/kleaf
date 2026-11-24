CREATE TABLE "quote_items" (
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
	"quote_public_id" text NOT NULL,
	"catalog_item_public_id" text,
	"name" text NOT NULL,
	"quantity" double precision NOT NULL,
	"unit_price" numeric(14, 2) NOT NULL,
	"discount_amount" numeric(14, 2),
	"vat_rate" numeric(6, 2),
	"line_total" numeric(14, 2) NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "quotes" (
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
	"customer_public_id" text,
	"status" text NOT NULL,
	"issue_date" text,
	"valid_until" text,
	"currency" text,
	"subtotal" numeric(14, 2),
	"vat_amount" numeric(14, 2),
	"discount_amount" numeric(14, 2),
	"total" numeric(14, 2),
	"notes" text,
	"accepted_sale_public_id" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "quote_items_org" ON "quote_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quote_items_public" ON "quote_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "quote_items_quote" ON "quote_items" USING btree ("quote_public_id");--> statement-breakpoint
CREATE INDEX "quotes_org" ON "quotes" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "quotes_public" ON "quotes" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "quotes_customer" ON "quotes" USING btree ("organization_id","customer_public_id");