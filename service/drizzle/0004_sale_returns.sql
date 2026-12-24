CREATE TABLE `sale_return_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`sale_return_id` text NOT NULL,
	`customer_sale_item_id` text NOT NULL,
	`quantity` real NOT NULL,
	`line_total` real NOT NULL,
	`net_amount` real NOT NULL,
	`tax_amount` real NOT NULL,
	`taxes` text NOT NULL,
	`damaged` integer DEFAULT false NOT NULL,
	`stock` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_return_items_public` ON `sale_return_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `sale_return_items_return` ON `sale_return_items` (`sale_return_id`);--> statement-breakpoint
CREATE INDEX `sale_return_items_line` ON `sale_return_items` (`customer_sale_item_id`);--> statement-breakpoint
CREATE TABLE `sale_returns` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_sale_id` text NOT NULL,
	`return_date` text NOT NULL,
	`amount` real NOT NULL,
	`net_amount` real NOT NULL,
	`tax_amount` real NOT NULL,
	`refund_amount` real NOT NULL,
	`refund_method` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_returns_public` ON `sale_returns` (`public_id`);--> statement-breakpoint
CREATE INDEX `sale_returns_sale` ON `sale_returns` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `sale_returns_day` ON `sale_returns` (`return_date`);--> statement-breakpoint
DROP INDEX `invoices_source_live`;--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_source_live` ON `invoices` (`source_type`,`source_id`) WHERE deleted_at is null and cancelled_at is null;--> statement-breakpoint
ALTER TABLE `customer_sale_items` ADD `source_line_id` text;--> statement-breakpoint
ALTER TABLE `customer_sales` ADD `returned_amount` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_sales` ADD `refunded_amount` real DEFAULT 0 NOT NULL;