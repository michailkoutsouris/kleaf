CREATE TABLE `saved_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`sync_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by_user_id` text,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	`name` text NOT NULL,
	`config` text NOT NULL,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `saved_reports_org` ON `saved_reports` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `saved_reports_public` ON `saved_reports` (`organization_id`,`public_id`);