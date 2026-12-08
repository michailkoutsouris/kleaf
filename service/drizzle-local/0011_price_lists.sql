CREATE TABLE `price_list_items` (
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
	`price_list_public_id` text NOT NULL,
	`catalog_item_public_id` text NOT NULL,
	`min_quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	FOREIGN KEY (`organization_id`,`price_list_public_id`) REFERENCES `price_lists`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`catalog_item_public_id`) REFERENCES `products_services`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `pli_org` ON `price_list_items` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `pli_public` ON `price_list_items` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `pli_list` ON `price_list_items` (`price_list_public_id`);--> statement-breakpoint
CREATE INDEX `pli_list_item` ON `price_list_items` (`price_list_public_id`,`catalog_item_public_id`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_customers` (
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
	`customer_type` text,
	`full_name` text NOT NULL,
	`company_name` text,
	`tax_id` text,
	`tax_office` text,
	`email` text,
	`phone` text,
	`country_code` text,
	`address` text,
	`city` text,
	`postal_code` text,
	`country` text,
	`customer_since` text,
	`last_purchase_date` text,
	`total_purchases` real,
	`total_visits` real,
	`average_purchase_value` real,
	`customer_segment` text,
	`preferred_contact_method` text,
	`marketing_consent` integer,
	`avatar_key` text,
	`notes` text,
	`is_active` integer,
	`price_list_id` text,
	`credit_limit` real,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`price_list_id`) REFERENCES `price_lists`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_customers`("id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "customer_type", "full_name", "company_name", "tax_id", "tax_office", "email", "phone", "country_code", "address", "city", "postal_code", "country", "customer_since", "last_purchase_date", "total_purchases", "total_visits", "average_purchase_value", "customer_segment", "preferred_contact_method", "marketing_consent", "avatar_key", "notes", "is_active", "price_list_id", "credit_limit", "created_by_user_id") SELECT "id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "customer_type", "full_name", "company_name", "tax_id", "tax_office", "email", "phone", "country_code", "address", "city", "postal_code", "country", "customer_since", "last_purchase_date", "total_purchases", "total_visits", "average_purchase_value", "customer_segment", "preferred_contact_method", "marketing_consent", "avatar_key", "notes", "is_active", "price_list_id", "credit_limit", "created_by_user_id" FROM `customers`;--> statement-breakpoint
DROP TABLE `customers`;--> statement-breakpoint
ALTER TABLE `__new_customers` RENAME TO `customers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `customers_org` ON `customers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `customers_public` ON `customers` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `customers_full_name` ON `customers` (`organization_id`,`full_name`);--> statement-breakpoint
CREATE INDEX `customers_email` ON `customers` (`organization_id`,`email`);