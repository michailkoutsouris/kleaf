CREATE TABLE `inventory_categories` (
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
	`slug` text,
	`description` text,
	`parent_category_id` text,
	`sort_order` integer,
	`is_active` integer
);
--> statement-breakpoint
CREATE INDEX `inv_cat_org` ON `inventory_categories` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_cat_public` ON `inventory_categories` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_cat_name` ON `inventory_categories` (`organization_id`,`name`);--> statement-breakpoint
CREATE TABLE `inventory_item_suppliers` (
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
	`inventory_item_id` text NOT NULL,
	`supplier_id` text NOT NULL,
	`supplier_sku` text,
	`cost_price` real,
	`lead_time_days` real,
	`minimum_order_qty` real,
	`is_primary` integer
);
--> statement-breakpoint
CREATE INDEX `inv_item_sup_org` ON `inventory_item_suppliers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_item_sup_public` ON `inventory_item_suppliers` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_item_sup_item` ON `inventory_item_suppliers` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `inv_item_sup_supplier` ON `inventory_item_suppliers` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `inventory_stock_movements` (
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
	`movement_type` text NOT NULL,
	`quantity` real NOT NULL,
	`stock_before` real,
	`stock_after` real,
	`unit_cost` real,
	`reference_type` text,
	`reference_id` text,
	`batch_number` text,
	`expiry_date` text,
	`tracking_detail` text,
	`notes` text,
	`performed_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `inv_mov_org` ON `inventory_stock_movements` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_mov_public` ON `inventory_stock_movements` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_mov_item` ON `inventory_stock_movements` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `inv_mov_type` ON `inventory_stock_movements` (`organization_id`,`movement_type`);