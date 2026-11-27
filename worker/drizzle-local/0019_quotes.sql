CREATE TABLE `quote_items` (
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
	`quote_public_id` text NOT NULL,
	`catalog_item_public_id` text,
	`name` text NOT NULL,
	`quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	`discount_amount` real,
	`vat_rate` real,
	`line_total` real,
	`notes` text,
	FOREIGN KEY (`organization_id`,`quote_public_id`) REFERENCES `quotes`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`catalog_item_public_id`) REFERENCES `products_services`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quote_items_org` ON `quote_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quote_items_public` ON `quote_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `quote_items_quote` ON `quote_items` (`organization_id`,`quote_public_id`);--> statement-breakpoint
CREATE TABLE `quotes` (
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
	`customer_public_id` text,
	`status` text NOT NULL,
	`issue_date` text,
	`valid_until` text,
	`currency` text,
	`subtotal` real,
	`vat_amount` real,
	`discount_amount` real,
	`total` real,
	`notes` text,
	`accepted_sale_public_id` text,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`customer_public_id`) REFERENCES `customers`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`accepted_sale_public_id`) REFERENCES `customer_sales`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `quotes_org` ON `quotes` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_public` ON `quotes` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `quotes_customer` ON `quotes` (`organization_id`,`customer_public_id`);