ALTER TABLE "service_appointments" ALTER COLUMN "vehicle_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "personnel" ADD COLUMN "working_hours" jsonb;--> statement-breakpoint
ALTER TABLE "personnel" ADD COLUMN "bookable_service_ids" jsonb;--> statement-breakpoint
ALTER TABLE "personnel" ADD COLUMN "calendar_color" text;--> statement-breakpoint
ALTER TABLE "products_services" ADD COLUMN "appointment_duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "products_services" ADD COLUMN "bookable_online" boolean;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "customer_name" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "customer_phone" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "customer_email" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "personnel_public_id" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "service_public_id" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "total_price" numeric(14, 2);--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "source" text;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "public_manage_token" text;--> statement-breakpoint
CREATE INDEX "appt_personnel" ON "service_appointments" USING btree ("organization_id","personnel_public_id");--> statement-breakpoint
CREATE INDEX "appt_service" ON "service_appointments" USING btree ("organization_id","service_public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appt_manage_token" ON "service_appointments" USING btree ("public_manage_token");