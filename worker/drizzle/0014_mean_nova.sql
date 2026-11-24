CREATE TABLE "polar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text,
	"processed" boolean DEFAULT false,
	"payload" jsonb,
	"received_at" bigint
);
--> statement-breakpoint
CREATE UNIQUE INDEX "polar_events_event" ON "polar_events" USING btree ("event_id");