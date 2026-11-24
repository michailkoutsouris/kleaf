CREATE TABLE "sync_changes" (
	"cursor" bigserial PRIMARY KEY NOT NULL,
	"scope_type" text NOT NULL,
	"scope_id" text NOT NULL,
	"transaction_id" bigint NOT NULL,
	"entity_kind" text NOT NULL,
	"entity_public_id" text,
	"operation" text NOT NULL,
	"row_version" integer,
	"invalidation_tags" jsonb NOT NULL,
	"actor_user_id" text,
	"client_mutation_id" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD COLUMN "operation_name" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD COLUMN "request_hash" text;--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD COLUMN "status" text DEFAULT 'completed' NOT NULL;--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD COLUMN "claimed_at" bigint;--> statement-breakpoint
ALTER TABLE "mutation_receipts" ADD COLUMN "completed_at" bigint;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "scheduled_start_utc" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "service_appointments" ADD COLUMN "scheduled_end_utc" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_mutation_receipts" ADD COLUMN "operation_name" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_mutation_receipts" ADD COLUMN "request_hash" text;--> statement-breakpoint
ALTER TABLE "user_mutation_receipts" ADD COLUMN "status" text DEFAULT 'completed' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_mutation_receipts" ADD COLUMN "claimed_at" bigint;--> statement-breakpoint
ALTER TABLE "user_mutation_receipts" ADD COLUMN "completed_at" bigint;--> statement-breakpoint
CREATE INDEX "sync_changes_scope_cursor" ON "sync_changes" USING btree ("scope_type","scope_id","cursor");--> statement-breakpoint
CREATE INDEX "sync_changes_created_at" ON "sync_changes" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mutation_receipts_org_operation_cmid" ON "mutation_receipts" USING btree ("organization_id","operation_name","client_mutation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_mutation_receipts_user_operation_cmid" ON "user_mutation_receipts" USING btree ("user_id","operation_name","client_mutation_id");--> statement-breakpoint

-- Canonical appointment instants are additive during the compatibility
-- window. Backfill every parseable legacy appointment before installing the
-- exclusion constraint so existing reservations participate immediately.
UPDATE "service_appointments" appointment
SET
  "scheduled_start_utc" = CASE
    WHEN appointment."scheduled_start" ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      THEN appointment."scheduled_start"::timestamptz
    ELSE appointment."scheduled_start"::timestamp AT TIME ZONE COALESCE(
      (
        SELECT zone.name
        FROM "settings" organization_settings
        JOIN pg_timezone_names zone
          ON zone.name = organization_settings."data" #>> '{booking,timezone}'
        WHERE organization_settings."organization_id" = appointment."organization_id"
        LIMIT 1
      ),
      'Europe/Athens'
    )
  END,
  "scheduled_end_utc" = CASE
    WHEN appointment."scheduled_end" IS NOT NULL
      AND appointment."scheduled_end" ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
      THEN appointment."scheduled_end"::timestamptz
    WHEN appointment."scheduled_end" IS NOT NULL
      THEN appointment."scheduled_end"::timestamp AT TIME ZONE COALESCE(
        (
          SELECT zone.name
          FROM "settings" organization_settings
          JOIN pg_timezone_names zone
            ON zone.name = organization_settings."data" #>> '{booking,timezone}'
          WHERE organization_settings."organization_id" = appointment."organization_id"
          LIMIT 1
        ),
        'Europe/Athens'
      )
    ELSE (
      CASE
        WHEN appointment."scheduled_start" ~ '(Z|[+-][0-9]{2}:[0-9]{2})$'
          THEN appointment."scheduled_start"::timestamptz
        ELSE appointment."scheduled_start"::timestamp AT TIME ZONE COALESCE(
          (
            SELECT zone.name
            FROM "settings" organization_settings
            JOIN pg_timezone_names zone
              ON zone.name = organization_settings."data" #>> '{booking,timezone}'
            WHERE organization_settings."organization_id" = appointment."organization_id"
            LIMIT 1
          ),
          'Europe/Athens'
        )
      END
    ) + make_interval(mins => GREATEST(COALESCE(appointment."duration_minutes", 30), 1))
  END
WHERE appointment."scheduled_start_utc" IS NULL
  AND appointment."scheduled_start" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}';--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "service_appointments"
    WHERE "deleted_at" IS NULL
      AND COALESCE("is_active", true)
      AND "status" NOT IN ('cancelled', 'no_show')
      AND "personnel_public_id" IS NOT NULL
      AND ("scheduled_start_utc" IS NULL OR "scheduled_end_utc" IS NULL)
  ) THEN
    RAISE EXCEPTION 'active personnel appointments must have parseable canonical UTC ranges before realtime scheduling migration';
  END IF;
END
$$;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "service_appointments"
  ADD CONSTRAINT "service_appointments_active_personnel_slot"
  EXCLUDE USING gist (
    "organization_id" WITH =,
    "personnel_public_id" WITH =,
    tstzrange("scheduled_start_utc", "scheduled_end_utc", '[)') WITH &&
  )
  WHERE (
    "deleted_at" IS NULL
    AND COALESCE("is_active", true)
    AND "status" NOT IN ('cancelled', 'no_show')
  );--> statement-breakpoint

-- Explicit registry for infrastructure/unscoped tables which intentionally do
-- not enter the client invalidation feed. CI/runtime coverage checks can
-- distinguish a deliberate boundary from an accidentally untracked table.
CREATE TABLE "sync_feed_ignored_tables" (
  "table_name" text PRIMARY KEY,
  "reason" text NOT NULL
);--> statement-breakpoint
CREATE TABLE "sync_feed_state" (
  "singleton" integer PRIMARY KEY CHECK ("singleton" = 1),
  "minimum_replay_cursor" bigint NOT NULL DEFAULT 0
);--> statement-breakpoint
INSERT INTO "sync_feed_state" ("singleton", "minimum_replay_cursor")
VALUES (1, 0)
ON CONFLICT ("singleton") DO NOTHING;--> statement-breakpoint
INSERT INTO "sync_feed_ignored_tables" ("table_name", "reason") VALUES
  ('sync_changes', 'feed storage; recursive capture is forbidden'),
  ('sync_feed_ignored_tables', 'feed configuration metadata'),
  ('sync_feed_state', 'feed retention watermark'),
  ('mutation_receipts', 'internal idempotency coordination'),
  ('user_mutation_receipts', 'internal idempotency coordination'),
  ('reset_attempts', 'unscoped security rate-limit data'),
  ('polar_events', 'provider delivery receipt; domain effects are scoped'),
  ('enterprise_leads', 'platform-owned pre-signup data'),
  ('admin_audit', 'platform-owned immutable audit'),
  ('verification', 'Better Auth unscoped verification secret metadata'),
  ('jwks', 'Better Auth signing infrastructure'),
  ('rateLimit', 'Better Auth rate-limit infrastructure')
ON CONFLICT ("table_name") DO UPDATE SET "reason" = EXCLUDED."reason";--> statement-breakpoint

CREATE OR REPLACE FUNCTION korvin_capture_sync_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  row_data jsonb;
  organization_scope text;
  user_scope text;
  public_identity text;
  row_version_value integer;
  operation_name text;
  tags jsonb;
  actor_id text;
  mutation_id text;
  created_ms bigint;
BEGIN
  row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  operation_name := lower(TG_OP);
  organization_scope := COALESCE(
    NULLIF(row_data->>'organization_id', ''),
    NULLIF(row_data->>'organizationId', ''),
    CASE
      WHEN TG_TABLE_NAME = 'external_intents'
        AND row_data->>'scope_type' = 'organization'
      THEN NULLIF(row_data->>'scope_id', '')
    END,
    CASE WHEN TG_TABLE_NAME = 'organization' THEN NULLIF(row_data->>'id', '') END
  );
  user_scope := COALESCE(
    NULLIF(row_data->>'user_id', ''),
    NULLIF(row_data->>'userId', ''),
    CASE
      WHEN TG_TABLE_NAME = 'external_intents'
        AND row_data->>'scope_type' = 'user'
      THEN NULLIF(row_data->>'scope_id', '')
    END,
    CASE WHEN TG_TABLE_NAME = 'user' THEN NULLIF(row_data->>'id', '') END
  );
  public_identity := COALESCE(
    NULLIF(row_data->>'public_id', ''),
    NULLIF(row_data->>'publicId', ''),
    NULLIF(row_data->>'id', '')
  );
  row_version_value := CASE
    WHEN COALESCE(row_data->>'version', '') ~ '^[0-9]+$'
      THEN (row_data->>'version')::integer
    ELSE NULL
  END;
  tags := to_jsonb(
    CASE
      WHEN public_identity IS NULL THEN ARRAY[TG_TABLE_NAME]
      ELSE ARRAY[TG_TABLE_NAME, TG_TABLE_NAME || ':' || public_identity]
    END
  );
  actor_id := NULLIF(current_setting('korvin.actor_user_id', true), '');
  mutation_id := NULLIF(current_setting('korvin.client_mutation_id', true), '');
  created_ms := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;

  IF organization_scope IS NOT NULL THEN
    INSERT INTO sync_changes (
      scope_type, scope_id, transaction_id, entity_kind,
      entity_public_id, operation, row_version, invalidation_tags,
      actor_user_id, client_mutation_id, created_at
    ) VALUES (
      'organization', organization_scope, txid_current(), TG_TABLE_NAME,
      public_identity, operation_name, row_version_value, tags,
      actor_id, mutation_id, created_ms
    );
  END IF;

  -- Auth/session/profile controls must wake the user's private channel. Member
  -- and user_events rows also have an organization scope and deliberately emit
  -- into both channels.
  IF user_scope IS NOT NULL AND (
    organization_scope IS NULL OR TG_TABLE_NAME IN ('member', 'user_events')
  ) THEN
    INSERT INTO sync_changes (
      scope_type, scope_id, transaction_id, entity_kind,
      entity_public_id, operation, row_version, invalidation_tags,
      actor_user_id, client_mutation_id, created_at
    ) VALUES (
      'user', user_scope, txid_current(), TG_TABLE_NAME,
      public_identity, operation_name, row_version_value, tags,
      actor_id, mutation_id, created_ms
    );
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION korvin_refresh_sync_feed_triggers()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  candidate record;
BEGIN
  FOR candidate IN
    SELECT t.table_name
    FROM information_schema.tables t
    WHERE t.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND NOT EXISTS (
        SELECT 1
        FROM sync_feed_ignored_tables i
        WHERE i.table_name = t.table_name
      )
      AND (
        t.table_name IN ('organization', 'user', 'external_intents')
        OR EXISTS (
          SELECT 1
          FROM information_schema.columns c
          WHERE c.table_schema = t.table_schema
            AND c.table_name = t.table_name
            AND c.column_name IN (
              'organization_id', 'organizationId', 'user_id', 'userId'
            )
        )
      )
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS korvin_sync_feed ON %I.%I',
      'public', candidate.table_name
    );
    EXECUTE format(
      'CREATE TRIGGER korvin_sync_feed AFTER INSERT OR UPDATE OR DELETE ON %I.%I FOR EACH ROW EXECUTE FUNCTION korvin_capture_sync_change()',
      'public', candidate.table_name
    );
  END LOOP;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION korvin_assert_sync_feed_coverage()
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  uncovered text;
BEGIN
  SELECT string_agg(candidates.table_name, ', ' ORDER BY candidates.table_name)
  INTO uncovered
  FROM (
    SELECT DISTINCT t.table_name
    FROM information_schema.tables t
    WHERE t.table_schema = 'public'
      AND t.table_type = 'BASE TABLE'
      AND NOT EXISTS (
        SELECT 1 FROM sync_feed_ignored_tables i
        WHERE i.table_name = t.table_name
      )
      AND (
        t.table_name IN ('organization', 'user', 'external_intents')
        OR EXISTS (
          SELECT 1 FROM information_schema.columns c
          WHERE c.table_schema = t.table_schema
            AND c.table_name = t.table_name
            AND c.column_name IN (
              'organization_id', 'organizationId', 'user_id', 'userId'
            )
        )
      )
      AND NOT EXISTS (
        SELECT 1
        FROM pg_trigger trigger_row
        JOIN pg_class relation ON relation.oid = trigger_row.tgrelid
        JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'public'
          AND relation.relname = t.table_name
          AND trigger_row.tgname = 'korvin_sync_feed'
          AND NOT trigger_row.tgisinternal
      )
  ) candidates;

  IF uncovered IS NOT NULL THEN
    RAISE EXCEPTION 'sync feed coverage missing for: %', uncovered;
  END IF;
END;
$$;--> statement-breakpoint

SELECT korvin_refresh_sync_feed_triggers();--> statement-breakpoint
SELECT korvin_assert_sync_feed_coverage();
