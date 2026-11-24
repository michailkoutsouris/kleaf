CREATE TABLE "invoice_sequences" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"series" text NOT NULL,
	"last_number" integer NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "series" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "sequence_number" integer;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "document_number" text;--> statement-breakpoint
-- Backfill: number every existing invoice per org in creation order (series A),
-- then seed the counters so new allocations continue the sequence.
WITH numbered AS (
  SELECT id, row_number() OVER (PARTITION BY organization_id ORDER BY created_at, public_id) AS seq
  FROM "invoices"
)
UPDATE "invoices" i SET
  "series" = 'A',
  "sequence_number" = n.seq,
  "document_number" = 'A-' || lpad(n.seq::text, 5, '0')
FROM numbered n WHERE n.id = i.id AND i."series" IS NULL;--> statement-breakpoint
INSERT INTO "invoice_sequences" ("id", "organization_id", "series", "last_number", "created_at")
SELECT gen_random_uuid()::text, organization_id, 'A', max(sequence_number), (extract(epoch from now()) * 1000)::bigint
FROM "invoices" WHERE series = 'A'
GROUP BY organization_id
ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_sequences_org_series" ON "invoice_sequences" USING btree ("organization_id","series");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_series_number" ON "invoices" USING btree ("organization_id","series","sequence_number") WHERE series is not null;