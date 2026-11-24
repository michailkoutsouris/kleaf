DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "invoices"
    WHERE "deleted_at" IS NULL
    GROUP BY "organization_id", "source_type", "source_public_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate live source-derived invoices must be reconciled before adding invoices_source_live';
  END IF;
END
$$;--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_source_live" ON "invoices" USING btree ("organization_id","source_type","source_public_id") WHERE deleted_at is null;
