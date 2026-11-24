ALTER TABLE "customer_sales" ADD COLUMN "payment_status" text;--> statement-breakpoint
ALTER TABLE "customer_sales" ADD COLUMN "paid_amount" numeric(14, 2);--> statement-breakpoint
-- Existing sales predate receivables: treat them as fully paid.
UPDATE "customer_sales" SET "payment_status" = 'paid', "paid_amount" = "amount" WHERE "payment_status" IS NULL;
