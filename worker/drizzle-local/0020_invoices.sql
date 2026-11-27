CREATE TABLE `invoice_sequences` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`series` text NOT NULL,
	`last_number` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_sequences_org_series` ON `invoice_sequences` (`organization_id`,`series`);--> statement-breakpoint
CREATE TABLE `invoices` (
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
	`source_type` text NOT NULL,
	`source_public_id` text NOT NULL,
	`source_sale_public_id` text,
	`series` text,
	`sequence_number` integer,
	`document_number` text,
	`cancelled_at` integer,
	`cancelled_by_user_id` text,
	`document_kind` text NOT NULL,
	`mydata_doc_type` text,
	`mydata_status` text,
	`mydata_mark` text,
	`mydata_uid` text,
	`mydata_qr_url` text,
	`mydata_submitted_at` integer,
	`mydata_error` text,
	`delivery_details` text,
	`related_invoice_public_id` text,
	`template` text NOT NULL,
	`language` text NOT NULL,
	`issue_date` text NOT NULL,
	`due_date` text,
	`currency` text NOT NULL,
	`payment_method` text,
	`issuer_snapshot` text NOT NULL,
	`customer_snapshot` text NOT NULL,
	`line_items` text NOT NULL,
	`totals` text NOT NULL,
	`labels` text NOT NULL,
	`source_metadata` text,
	`notes` text,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`related_invoice_public_id`) REFERENCES `invoices`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `invoices_org` ON `invoices` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_public` ON `invoices` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `invoices_source` ON `invoices` (`organization_id`,`source_type`,`source_public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_source_live` ON `invoices` (`organization_id`,`source_type`,`source_public_id`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `invoices_issue_date` ON `invoices` (`organization_id`,`issue_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_series_number` ON `invoices` (`organization_id`,`series`,`sequence_number`) WHERE series is not null;