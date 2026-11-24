ALTER TABLE "invoices" ADD COLUMN "cancelled_at" bigint;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "cancelled_by_user_id" text;