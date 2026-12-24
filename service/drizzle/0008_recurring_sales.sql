CREATE TABLE `recurring_sales` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_id` text NOT NULL,
	`items` text NOT NULL,
	`amount` real NOT NULL,
	`currency` text NOT NULL,
	`payment_method` text NOT NULL,
	`recurrence` text NOT NULL,
	`first_due_date` text NOT NULL,
	`posted_count` integer DEFAULT 0 NOT NULL,
	`next_due_date` text NOT NULL,
	`is_active` integer,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recurring_sales_public` ON `recurring_sales` (`public_id`);--> statement-breakpoint
CREATE INDEX `recurring_sales_next_due` ON `recurring_sales` (`next_due_date`);