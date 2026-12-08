CREATE TABLE `fiscal_documents` (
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
	`channel` text NOT NULL,
	`document_number` text NOT NULL,
	`authority_mark` text NOT NULL,
	`customer_sale_public_id` text,
	`invoice_public_id` text,
	FOREIGN KEY (`organization_id`,`customer_sale_public_id`) REFERENCES `customer_sales`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`organization_id`,`invoice_public_id`) REFERENCES `invoices`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `fiscal_documents_org` ON `fiscal_documents` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `fiscal_documents_public` ON `fiscal_documents` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `fiscal_documents_sale` ON `fiscal_documents` (`organization_id`,`customer_sale_public_id`);--> statement-breakpoint
CREATE INDEX `fiscal_documents_invoice` ON `fiscal_documents` (`organization_id`,`invoice_public_id`);--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_status`;--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_mark`;--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_uid`;--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_qr_url`;--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_submitted_at`;--> statement-breakpoint
ALTER TABLE `invoices` DROP COLUMN `mydata_error`;