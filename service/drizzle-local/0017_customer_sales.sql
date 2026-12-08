CREATE TABLE `customer_sale_item_stock_impacts` (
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
	`customer_sale_id` text NOT NULL,
	`customer_sale_item_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`quantity_consumed` real NOT NULL,
	`impact_source` text NOT NULL,
	`source_product_service_id` text,
	`source_product_service_public_id` text,
	`stock_movement_id` text,
	`stock_reversal_movement_id` text,
	`notes` text,
	FOREIGN KEY (`organization_id`,`customer_sale_id`) REFERENCES `customer_sales`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`inventory_item_id`) REFERENCES `inventory_items`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `csisi_org` ON `customer_sale_item_stock_impacts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `csisi_public` ON `customer_sale_item_stock_impacts` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `csisi_sale` ON `customer_sale_item_stock_impacts` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `csisi_sale_item` ON `customer_sale_item_stock_impacts` (`customer_sale_item_id`);--> statement-breakpoint
CREATE INDEX `csisi_item` ON `customer_sale_item_stock_impacts` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `customer_sale_items` (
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
	`customer_sale_id` text NOT NULL,
	`product_service_id` text,
	`product_service_public_id` text,
	`template_public_id` text,
	`quantity` real,
	`unit_price` real,
	`discount_amount` real,
	`line_total` real,
	`vat_rate` real,
	`notes` text,
	`name` text,
	`unit_label` text,
	`category_code` text,
	`category_label` text,
	FOREIGN KEY (`organization_id`,`customer_sale_id`) REFERENCES `customer_sales`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`product_service_public_id`) REFERENCES `products_services`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `csi_org` ON `customer_sale_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `csi_public` ON `customer_sale_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `csi_sale` ON `customer_sale_items` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `csi_ps` ON `customer_sale_items` (`product_service_id`);