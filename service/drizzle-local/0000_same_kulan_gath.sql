CREATE TABLE `activity_log` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`actor_user_id` text,
	`actor_name` text,
	`change_source` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_public_id` text,
	`entity_label` text,
	`before` text,
	`after` text,
	`client_mutation_id` text,
	`reversed_at` integer,
	`reversed_by_user_id` text,
	`reversal_of_id` text
);
--> statement-breakpoint
CREATE INDEX `activity_log_org` ON `activity_log` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `activity_log_entity` ON `activity_log` (`organization_id`,`entity_type`,`entity_public_id`);--> statement-breakpoint
CREATE INDEX `activity_log_actor` ON `activity_log` (`organization_id`,`actor_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `activity_log_cmid` ON `activity_log` (`organization_id`,`client_mutation_id`,`entity_public_id`,`action`);--> statement-breakpoint
CREATE TABLE `customer_sales` (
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
	`customer_id` text,
	`customer_public_id` text,
	`sale_date` text,
	`amount` real,
	`payment_method` text,
	`payment_status` text,
	`paid_amount` real,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `cust_sales_org` ON `customer_sales` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `cust_sales_public` ON `customer_sales` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `cust_sales_customer` ON `customer_sales` (`customer_id`);--> statement-breakpoint
CREATE TABLE `customers` (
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
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `customers_org` ON `customers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `customers_public` ON `customers` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `customers_full_name` ON `customers` (`organization_id`,`full_name`);--> statement-breakpoint
CREATE INDEX `customers_email` ON `customers` (`organization_id`,`email`);--> statement-breakpoint
CREATE TABLE `mutation_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`client_mutation_id` text NOT NULL,
	`operation_name` text DEFAULT 'legacy' NOT NULL,
	`request_hash` text,
	`status` text DEFAULT 'completed' NOT NULL,
	`claimed_at` integer,
	`completed_at` integer,
	`device_id` text,
	`result` text,
	`touched_sync_ids` text,
	`entity_kinds` text,
	`applied_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `mutation_receipts_org_cmid` ON `mutation_receipts` (`organization_id`,`client_mutation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mutation_receipts_org_operation_cmid` ON `mutation_receipts` (`organization_id`,`operation_name`,`client_mutation_id`);--> statement-breakpoint
CREATE TABLE `price_lists` (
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
	`adjustment_percent` real,
	`notes` text,
	`is_active` integer,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `price_lists_org` ON `price_lists` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `price_lists_public` ON `price_lists` (`organization_id`,`public_id`);