-- Backfill every existing versioned row before enforcing the default/non-null
-- invariant. Dynamic discovery keeps this migration aligned with the schema
-- without risking a generated SET NOT NULL against legacy nulls.
DO $$
DECLARE
  versioned record;
BEGIN
  FOR versioned IN
    SELECT c.table_schema, c.table_name
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.column_name = 'version'
      AND c.data_type = 'integer'
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_trigger trigger_row
      JOIN pg_class relation ON relation.oid = trigger_row.tgrelid
      JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = versioned.table_schema
        AND relation.relname = versioned.table_name
        AND trigger_row.tgname = 'korvin_sync_feed'
        AND NOT trigger_row.tgisinternal
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I.%I DISABLE TRIGGER korvin_sync_feed',
        versioned.table_schema,
        versioned.table_name
      );
    END IF;
    EXECUTE format(
      'UPDATE %I.%I SET version = 1 WHERE version IS NULL',
      versioned.table_schema,
      versioned.table_name
    );
    EXECUTE format(
      'ALTER TABLE %I.%I ALTER COLUMN version SET DEFAULT 1',
      versioned.table_schema,
      versioned.table_name
    );
    EXECUTE format(
      'ALTER TABLE %I.%I ALTER COLUMN version SET NOT NULL',
      versioned.table_schema,
      versioned.table_name
    );
    IF EXISTS (
      SELECT 1
      FROM pg_trigger trigger_row
      JOIN pg_class relation ON relation.oid = trigger_row.tgrelid
      JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = versioned.table_schema
        AND relation.relname = versioned.table_name
        AND trigger_row.tgname = 'korvin_sync_feed'
        AND NOT trigger_row.tgisinternal
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I.%I ENABLE TRIGGER korvin_sync_feed',
        versioned.table_schema,
        versioned.table_name
      );
    END IF;
  END LOOP;
END;
$$;--> statement-breakpoint

-- Do not silently discard ambiguous settings. If historical races created more
-- than one row, stop with the exact organization ids for operator resolution.
DO $$
DECLARE
  duplicate_orgs text;
BEGIN
  SELECT string_agg(organization_id, ', ' ORDER BY organization_id)
  INTO duplicate_orgs
  FROM (
    SELECT organization_id
    FROM settings
    GROUP BY organization_id
    HAVING count(*) > 1
  ) duplicates;

  IF duplicate_orgs IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot enforce one settings row per organization; duplicates exist for: %',
      duplicate_orgs;
  END IF;
END;
$$;--> statement-breakpoint

DROP INDEX "settings_org";--> statement-breakpoint
CREATE UNIQUE INDEX "settings_org" ON "settings" USING btree ("organization_id");
