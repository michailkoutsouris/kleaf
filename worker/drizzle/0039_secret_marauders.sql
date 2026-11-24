DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "platform_webhooks"
    WHERE "platform_webhook_id" IS NOT NULL
    GROUP BY "organization_id", "platform", "platform_webhook_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate platform webhook identities must be reconciled before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "processed_emails"
    GROUP BY "organization_id", "message_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate processed email identities must be reconciled before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "webhook_events"
    WHERE "platform_event_id" IS NOT NULL
    GROUP BY "organization_id", "platform_event_id"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'duplicate provider webhook deliveries must be reconciled before migration';
  END IF;
END
$$;--> statement-breakpoint
DROP INDEX "proc_emails_message";--> statement-breakpoint
DROP INDEX "wh_events_platform_event";--> statement-breakpoint
CREATE UNIQUE INDEX "plat_wh_provider_identity" ON "platform_webhooks" USING btree ("organization_id","platform","platform_webhook_id") WHERE platform_webhook_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "proc_emails_message" ON "processed_emails" USING btree ("organization_id","message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "wh_events_platform_event" ON "webhook_events" USING btree ("organization_id","platform_event_id") WHERE platform_event_id is not null;
