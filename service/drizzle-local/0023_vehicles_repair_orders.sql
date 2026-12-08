CREATE TABLE `repair_order_items` (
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
	`repair_order_id` text NOT NULL,
	`line_type` text NOT NULL,
	`product_service_id` text,
	`product_service_public_id` text,
	`inventory_item_id` text,
	`inventory_item_public_id` text,
	`description` text,
	`quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	`discount_amount` real,
	`vat_rate` real,
	`line_total` real,
	`consumed_from_stock` integer,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `roi_org` ON `repair_order_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `roi_public` ON `repair_order_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `roi_ro` ON `repair_order_items` (`repair_order_id`);--> statement-breakpoint
CREATE INDEX `roi_item` ON `repair_order_items` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `roi_ps` ON `repair_order_items` (`product_service_id`);--> statement-breakpoint
CREATE TABLE `vehicle_check_ins` (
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
	`vehicle_plate` text NOT NULL,
	`vehicle_public_id` text,
	`customer_public_id` text,
	`entry_type` text NOT NULL,
	`checked_in_at` integer NOT NULL,
	`checked_out_at` integer,
	`related_entity_type` text,
	`related_public_id` text,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `vehicle_check_ins_org` ON `vehicle_check_ins` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `vehicle_check_ins_public` ON `vehicle_check_ins` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `vehicle_check_ins_plate` ON `vehicle_check_ins` (`organization_id`,`vehicle_plate`);--> statement-breakpoint
CREATE INDEX `vehicle_check_ins_related` ON `vehicle_check_ins` (`organization_id`,`related_entity_type`,`related_public_id`);