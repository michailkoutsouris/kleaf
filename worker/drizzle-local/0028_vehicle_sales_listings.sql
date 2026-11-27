CREATE TABLE `vehicle_sales_listings` (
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
	`vehicle_id` text NOT NULL,
	`vehicle_public_id` text,
	`acquisition_cost` real,
	`acquisition_date` text,
	`acquisition_source` text,
	`trade_in_vehicle_id` text,
	`asking_price` real,
	`minimum_price` real,
	`listing_status` text NOT NULL,
	`listed_at` text,
	`sold_at` text,
	`sold_price` real,
	`sold_to_customer_id` text,
	`sold_to_customer_public_id` text,
	`customer_sale_id` text,
	`customer_sale_public_id` text,
	`description` text,
	`feature_points` text,
	`is_active` integer,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `vsl_org` ON `vehicle_sales_listings` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `vsl_public` ON `vehicle_sales_listings` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `vsl_vehicle` ON `vehicle_sales_listings` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `vsl_status` ON `vehicle_sales_listings` (`organization_id`,`listing_status`);