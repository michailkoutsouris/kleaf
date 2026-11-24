ALTER TABLE "invoices" ADD COLUMN "last_emailed_at" bigint;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "last_emailed_to" text;