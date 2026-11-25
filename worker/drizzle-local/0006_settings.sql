CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`sync_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by_user_id` text,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	`base_register_amount` real,
	`currency` text,
	`data` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `settings_org` ON `settings` (`organization_id`);