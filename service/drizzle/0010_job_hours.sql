CREATE TABLE `job_hours` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`repair_order_id` text NOT NULL,
	`personnel_id` text NOT NULL,
	`date` text NOT NULL,
	`hours` real NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_hours_public` ON `job_hours` (`public_id`);--> statement-breakpoint
CREATE INDEX `job_hours_order` ON `job_hours` (`repair_order_id`);--> statement-breakpoint
CREATE INDEX `job_hours_person` ON `job_hours` (`personnel_id`,`date`);--> statement-breakpoint
CREATE INDEX `job_hours_date` ON `job_hours` (`date`);