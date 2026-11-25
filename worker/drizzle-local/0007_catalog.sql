CREATE TABLE `inventory_items` (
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
	`sku` text NOT NULL,
	`barcode` text,
	`barcode_type` text,
	`item_name` text NOT NULL,
	`item_name_en` text,
	`item_description` text,
	`category_id` text,
	`primary_supplier_id` text,
	`location_id` text,
	`unit_of_measure` text,
	`cost_price` real,
	`retail_price` real,
	`wholesale_price` real,
	`current_stock` real,
	`reserved_stock` real,
	`minimum_stock` real,
	`reorder_quantity` real,
	`warehouse_location` text,
	`weight_kg` real,
	`track_stock` integer,
	`allow_negative_stock` integer,
	`storage_notes` text,
	`tracking_mode` text,
	`warranty_months` integer,
	`is_active` integer,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inv_items_org` ON `inventory_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_items_public` ON `inventory_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_items_sku` ON `inventory_items` (`organization_id`,`sku`);--> statement-breakpoint
CREATE INDEX `inv_items_category` ON `inventory_items` (`category_id`);--> statement-breakpoint
CREATE TABLE `product_inventory_components` (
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
	`product_service_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`component_type` text,
	`quantity_required` real NOT NULL,
	`unit_cost` real,
	`wastage_percent` real,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `pic_org` ON `product_inventory_components` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pic_public` ON `product_inventory_components` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `pic_ps` ON `product_inventory_components` (`product_service_id`);--> statement-breakpoint
CREATE INDEX `pic_item` ON `product_inventory_components` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `product_service_bundle_components` (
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
	`parent_product_service_id` text NOT NULL,
	`child_product_service_id` text NOT NULL,
	`quantity_required` real NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `psbc_org` ON `product_service_bundle_components` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `psbc_public` ON `product_service_bundle_components` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `psbc_parent` ON `product_service_bundle_components` (`parent_product_service_id`);--> statement-breakpoint
CREATE INDEX `psbc_child` ON `product_service_bundle_components` (`child_product_service_id`);--> statement-breakpoint
CREATE TABLE `product_service_suppliers` (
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
	`product_service_id` text NOT NULL,
	`supplier_id` text NOT NULL,
	`supplier_sku` text,
	`cost_price` real,
	`lead_time_days` real,
	`minimum_order_qty` real,
	`is_primary` integer,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `pss_org` ON `product_service_suppliers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pss_public` ON `product_service_suppliers` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `pss_ps` ON `product_service_suppliers` (`product_service_id`);--> statement-breakpoint
CREATE INDEX `pss_supplier` ON `product_service_suppliers` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `product_service_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text NOT NULL,
	`organization_id` text NOT NULL,
	`sync_id` text,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_by_user_id` text,
	`deleted_at` integer,
	`deleted_by_user_id` text,
	`category_code` text,
	`category_label` text,
	`template_name` text NOT NULL,
	`sector_code` text,
	`sector_label` text,
	`item_type` text,
	`vat_rate` real,
	`unit_label` text,
	`is_custom` integer,
	`is_active` integer,
	`description` text,
	`created_at` integer NOT NULL,
	`updated_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pst_public` ON `product_service_templates` (`public_id`);--> statement-breakpoint
CREATE INDEX `pst_org` ON `product_service_templates` (`organization_id`);--> statement-breakpoint
CREATE INDEX `pst_category` ON `product_service_templates` (`category_code`);--> statement-breakpoint
CREATE INDEX `pst_name` ON `product_service_templates` (`template_name`);--> statement-breakpoint
CREATE TABLE `products_services` (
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
	`template_id` text,
	`template_public_id` text NOT NULL,
	`custom_name` text NOT NULL,
	`default_price` real,
	`vat_rate` real,
	`item_type` text,
	`unit_label` text,
	`location_id` text,
	`linked_inventory_item_id` text,
	`linked_inventory_item_public_id` text,
	`is_made_in_house` integer,
	`is_active` integer,
	`is_potential_sale` integer,
	`appointment_duration_minutes` integer,
	`bookable_online` integer,
	`notes` text,
	`category_code` text,
	`category_label` text,
	`template_name` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ps_org` ON `products_services` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ps_public` ON `products_services` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `ps_template` ON `products_services` (`template_id`);--> statement-breakpoint
CREATE INDEX `ps_template_public` ON `products_services` (`organization_id`,`template_public_id`);--> statement-breakpoint
CREATE INDEX `ps_linked_item` ON `products_services` (`linked_inventory_item_id`);