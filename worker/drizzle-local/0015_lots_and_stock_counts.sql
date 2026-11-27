CREATE TABLE `inventory_lots` (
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
	`inventory_item_id` text NOT NULL,
	`lot_number` text NOT NULL,
	`expiry_date` text,
	`quantity_received` real NOT NULL,
	`quantity_remaining` real NOT NULL,
	`received_at` integer NOT NULL,
	`source_type` text,
	`source_id` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `inv_lots_org` ON `inventory_lots` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_lots_public` ON `inventory_lots` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_lots_item` ON `inventory_lots` (`organization_id`,`inventory_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_lots_number` ON `inventory_lots` (`organization_id`,`inventory_item_id`,`lot_number`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `inv_lots_expiry` ON `inventory_lots` (`organization_id`,`expiry_date`);--> statement-breakpoint
CREATE TABLE `inventory_serials` (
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
	`inventory_item_id` text NOT NULL,
	`serial_number` text NOT NULL,
	`status` text NOT NULL,
	`received_at` integer NOT NULL,
	`source_type` text,
	`source_id` text,
	`sold_at` integer,
	`sold_ref_type` text,
	`sold_ref_id` text,
	`warranty_months` integer,
	`warranty_until` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `inv_serials_org` ON `inventory_serials` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_serials_public` ON `inventory_serials` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_serials_item` ON `inventory_serials` (`organization_id`,`inventory_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_serials_number` ON `inventory_serials` (`organization_id`,`inventory_item_id`,`serial_number`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `inv_serials_status` ON `inventory_serials` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `inventory_stock_count_items` (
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
	`stock_count_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`expected_quantity` real,
	`counted_quantity` real,
	`variance_quantity` real,
	`status` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `inv_count_item_org` ON `inventory_stock_count_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_count_item_public` ON `inventory_stock_count_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_count_item_count` ON `inventory_stock_count_items` (`stock_count_id`);--> statement-breakpoint
CREATE INDEX `inv_count_item_item` ON `inventory_stock_count_items` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `inventory_stock_counts` (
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
	`count_number` text,
	`count_type` text,
	`location_id` text,
	`status` text,
	`scheduled_at` integer,
	`completed_at` integer,
	`notes` text,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inv_count_org` ON `inventory_stock_counts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_count_public` ON `inventory_stock_counts` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_count_status` ON `inventory_stock_counts` (`organization_id`,`status`);