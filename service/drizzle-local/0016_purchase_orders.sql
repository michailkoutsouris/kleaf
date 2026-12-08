CREATE TABLE `purchase_order_items` (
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
	`purchase_order_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`description` text,
	`quantity_ordered` real NOT NULL,
	`quantity_received` real,
	`unit_price` real,
	`discount_percent` real,
	`tax_rate` real,
	`line_total` real,
	`status` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `poi_org` ON `purchase_order_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `poi_public` ON `purchase_order_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `poi_po` ON `purchase_order_items` (`purchase_order_id`);--> statement-breakpoint
CREATE INDEX `poi_item` ON `purchase_order_items` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `purchase_order_receipt_items` (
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
	`receipt_id` text NOT NULL,
	`purchase_order_item_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`quantity_received` real NOT NULL,
	`inspection_status` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `pori_org` ON `purchase_order_receipt_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pori_public` ON `purchase_order_receipt_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `pori_receipt` ON `purchase_order_receipt_items` (`receipt_id`);--> statement-breakpoint
CREATE INDEX `pori_po_item` ON `purchase_order_receipt_items` (`purchase_order_item_id`);--> statement-breakpoint
CREATE TABLE `purchase_order_receipts` (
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
	`purchase_order_id` text NOT NULL,
	`status` text,
	`received_at` integer,
	`receipt_date` text,
	`notes` text,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `por_org` ON `purchase_order_receipts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `por_public` ON `purchase_order_receipts` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `por_po` ON `purchase_order_receipts` (`purchase_order_id`);--> statement-breakpoint
CREATE TABLE `purchase_orders` (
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
	`supplier_id` text NOT NULL,
	`status` text,
	`location_id` text,
	`order_date` text,
	`expected_delivery_date` text,
	`received_date` text,
	`notes` text,
	`internal_notes` text,
	`payment_status` text,
	`payment_method` text,
	`payment_reference` text,
	`shipping_address` text,
	`subtotal` real,
	`tax_amount` real,
	`shipping_cost` real,
	`discount_amount` real,
	`currency` text,
	`total_amount` real,
	`paid_amount` real,
	`created_by_user_id` text,
	`approved_by_user_id` text,
	`approved_at` integer,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `po_org` ON `purchase_orders` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `po_public` ON `purchase_orders` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `po_supplier` ON `purchase_orders` (`supplier_id`);