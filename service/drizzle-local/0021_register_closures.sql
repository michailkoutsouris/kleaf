CREATE TABLE `register_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`sync_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by_user_id` text,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	`public_id` text NOT NULL,
	`date` text NOT NULL,
	`location_id` text,
	`opening_cash` real,
	`cash_sales` real NOT NULL,
	`card_sales` real NOT NULL,
	`total_sales` real NOT NULL,
	`closing_cash` real NOT NULL,
	`notes` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reg_closures_org` ON `register_closures` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reg_closures_public` ON `register_closures` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `reg_closures_sync` ON `register_closures` (`organization_id`,`sync_id`);--> statement-breakpoint
CREATE INDEX `reg_closures_date` ON `register_closures` (`organization_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reg_closures_org_date_loc_live` ON `register_closures` (`organization_id`,`date`,`location_id`) WHERE deleted_at is null;