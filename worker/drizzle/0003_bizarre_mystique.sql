ALTER TABLE "product_service_templates" ADD COLUMN "organization_id" text;--> statement-breakpoint
CREATE INDEX "pst_org" ON "product_service_templates" USING btree ("organization_id");