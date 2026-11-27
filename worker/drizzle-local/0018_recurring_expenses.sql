CREATE TABLE `recurring_expenses` (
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
	`supplier_id` text,
	`amount` real NOT NULL,
	`cadence` text NOT NULL,
	`next_due_date` text NOT NULL,
	`is_active` integer,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `recurring_expenses_org` ON `recurring_expenses` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `recurring_expenses_public` ON `recurring_expenses` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `recurring_expenses_next_due` ON `recurring_expenses` (`organization_id`,`next_due_date`);