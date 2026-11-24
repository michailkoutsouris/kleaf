CREATE TABLE "share_links" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"token" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_public_id" text NOT NULL,
	"expires_at" bigint,
	"revoked_at" bigint,
	"last_viewed_at" bigint,
	"view_count" integer,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE INDEX "share_links_org" ON "share_links" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "share_links_public" ON "share_links" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE UNIQUE INDEX "share_links_token" ON "share_links" USING btree ("token");--> statement-breakpoint
CREATE INDEX "share_links_entity" ON "share_links" USING btree ("organization_id","entity_type","entity_public_id");