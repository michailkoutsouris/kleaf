CREATE TABLE "mydata_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"aade_user_id" text NOT NULL,
	"subscription_key" text NOT NULL,
	"environment" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"updated_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "mydata_transmissions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"invoice_public_id" text NOT NULL,
	"direction" text NOT NULL,
	"status" text NOT NULL,
	"environment" text,
	"mark" text,
	"uid" text,
	"qr_url" text,
	"error_message" text,
	"request_payload" text,
	"response_payload" text,
	"created_at" bigint NOT NULL,
	"created_by_user_id" text
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_status" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_mark" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_uid" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_qr_url" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_submitted_at" bigint;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "mydata_error" text;--> statement-breakpoint
CREATE UNIQUE INDEX "mydata_credentials_org" ON "mydata_credentials" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "mydata_tx_org" ON "mydata_transmissions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "mydata_tx_invoice" ON "mydata_transmissions" USING btree ("organization_id","invoice_public_id");