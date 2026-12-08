CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`actions` text NOT NULL,
	`attention` text,
	`read_at` integer,
	`dismissed_at` integer,
	`dedupe_key` text
);
--> statement-breakpoint
CREATE INDEX `notifications_org_created` ON `notifications` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe` ON `notifications` (`organization_id`,`dedupe_key`);