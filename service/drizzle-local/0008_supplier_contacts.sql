CREATE TABLE `inventory_supplier_contacts` (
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
	`full_name` text NOT NULL,
	`role` text,
	`email` text,
	`phone` text,
	`mobile` text,
	`is_primary` integer,
	`notes` text
);
--> statement-breakpoint
CREATE INDEX `inv_sup_contact_org` ON `inventory_supplier_contacts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_sup_contact_public` ON `inventory_supplier_contacts` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `inv_sup_contact_supplier` ON `inventory_supplier_contacts` (`supplier_id`);