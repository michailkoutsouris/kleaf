CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`mime_type` text NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
CREATE INDEX `files_org` ON `files` (`organization_id`);--> statement-breakpoint
CREATE TABLE `inventory_suppliers` (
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
	`company_name` text NOT NULL,
	`trade_name` text,
	`tax_id` text,
	`tax_office` text,
	`phone` text,
	`mobile` text,
	`email` text,
	`website` text,
	`address` text,
	`city` text,
	`postal_code` text,
	`country` text,
	`payment_terms` text,
	`payment_method` text,
	`supplier_type` text,
	`credit_limit` real,
	`currency` text,
	`bank_name` text,
	`bank_iban` text,
	`rating` real,
	`avatar_key` text,
	`notes` text,
	`is_active` integer
);
--> statement-breakpoint
CREATE INDEX `inv_sup_org` ON `inventory_suppliers` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_sup_public` ON `inventory_suppliers` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_sup_company` ON `inventory_suppliers` (`organization_id`,`company_name`);