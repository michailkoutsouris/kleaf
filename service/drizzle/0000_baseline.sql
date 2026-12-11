CREATE TABLE `activity_log` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`change_source` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_public_id` text,
	`entity_label` text,
	`before` text,
	`after` text,
	`client_mutation_id` text,
	`reversed_at` integer,
	`reversal_of_id` text
);
--> statement-breakpoint
CREATE INDEX `activity_log_org` ON `activity_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `activity_log_entity` ON `activity_log` (`entity_type`,`entity_public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `activity_log_cmid` ON `activity_log` (`client_mutation_id`,`entity_public_id`,`action`);--> statement-breakpoint
CREATE TABLE `agent_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`agent_name` text NOT NULL,
	`token_hash` text NOT NULL,
	`revoked_at` integer,
	`enabled` integer DEFAULT true NOT NULL,
	`can_read` integer DEFAULT true NOT NULL,
	`can_change` integer DEFAULT false NOT NULL,
	`can_see_prices` integer DEFAULT false NOT NULL,
	`areas` text DEFAULT '["stock"]' NOT NULL,
	`changes_on` text,
	`changes_that_day` integer DEFAULT 0 NOT NULL,
	`changes_total` integer DEFAULT 0 NOT NULL,
	`last_used_at` integer,
	`icon` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_grants_public` ON `agent_grants` (`public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_grants_token` ON `agent_grants` (`token_hash`);--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`platform` text,
	`platform_booking_id` text,
	`platform_confirmation_code` text,
	`property_name` text,
	`guest_name` text,
	`guest_email` text,
	`guest_phone` text,
	`guest_tax_id` text,
	`guest_country` text,
	`check_in_date` text,
	`check_out_date` text,
	`num_guests` real,
	`num_nights` real,
	`total_price` real,
	`currency` text,
	`net_amount` real,
	`tourist_tax` real,
	`guest_service_fee` real,
	`host_service_fee` real,
	`gross_revenue` real,
	`booking_status` text,
	`booking_date` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_public` ON `bookings` (`public_id`);--> statement-breakpoint
CREATE INDEX `bookings_platform_booking` ON `bookings` (`platform_booking_id`);--> statement-breakpoint
CREATE INDEX `bookings_confirmation` ON `bookings` (`platform_confirmation_code`);--> statement-breakpoint
CREATE INDEX `bookings_checkin` ON `bookings` (`check_in_date`);--> statement-breakpoint
CREATE TABLE `business_profile` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`company_name` text,
	`tax_id` text,
	`tax_office` text,
	`gemi_number` text,
	`gemi_office` text,
	`business_profession` text,
	`street` text,
	`street_number` text,
	`city` text,
	`postal_code` text,
	`region` text
);
--> statement-breakpoint
CREATE TABLE `calendar_events` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`calendar_id` text,
	`title` text NOT NULL,
	`description` text,
	`location` text,
	`start_at` text NOT NULL,
	`end_at` text,
	`all_day` integer,
	`color` text,
	`notes` text,
	`recurrence` text,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cal_events_public` ON `calendar_events` (`public_id`);--> statement-breakpoint
CREATE INDEX `cal_events_start` ON `calendar_events` (`start_at`);--> statement-breakpoint
CREATE TABLE `calendar_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`color` text NOT NULL,
	`default_visible` integer,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cal_sources_public` ON `calendar_sources` (`public_id`);--> statement-breakpoint
CREATE TABLE `customer_sale_item_stock_impacts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_sale_id` text NOT NULL,
	`customer_sale_item_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`quantity_consumed` real NOT NULL,
	`impact_source` text NOT NULL,
	`source_product_service_id` text,
	`stock_movement_id` text,
	`stock_reversal_movement_id` text,
	`tracking_detail` text,
	`notes` text,
	FOREIGN KEY (`customer_sale_id`) REFERENCES `customer_sales`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`inventory_item_id`) REFERENCES `inventory_items`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `csisi_public` ON `customer_sale_item_stock_impacts` (`public_id`);--> statement-breakpoint
CREATE INDEX `csisi_sale` ON `customer_sale_item_stock_impacts` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `csisi_sale_item` ON `customer_sale_item_stock_impacts` (`customer_sale_item_id`);--> statement-breakpoint
CREATE INDEX `csisi_item` ON `customer_sale_item_stock_impacts` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `customer_sale_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_sale_id` text NOT NULL,
	`product_service_id` text,
	`template_public_id` text,
	`quantity` real,
	`unit_price` real,
	`discount_amount` real,
	`line_total` real,
	`vat_rate` real,
	`tax_group_id` text,
	`net_amount` real,
	`tax_amount` real,
	`taxes` text,
	`notes` text,
	`name` text,
	`unit_label` text,
	`category_code` text,
	`category_label` text,
	FOREIGN KEY (`customer_sale_id`) REFERENCES `customer_sales`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_service_id`) REFERENCES `products_services`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `csi_public` ON `customer_sale_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `csi_sale` ON `customer_sale_items` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `csi_ps` ON `customer_sale_items` (`product_service_id`);--> statement-breakpoint
CREATE TABLE `customer_sales` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_id` text,
	`sale_date` text,
	`amount` real,
	`payment_method` text NOT NULL,
	`payment_status` text,
	`paid_amount` real,
	`notes` text,
	`currency` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cust_sales_public` ON `customer_sales` (`public_id`);--> statement-breakpoint
CREATE INDEX `cust_sales_customer` ON `customer_sales` (`customer_id`);--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
	`tax_group_id` text,
	FOREIGN KEY (`price_list_id`) REFERENCES `price_lists`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_public` ON `customers` (`public_id`);--> statement-breakpoint
CREATE INDEX `customers_full_name` ON `customers` (`full_name`);--> statement-breakpoint
CREATE INDEX `customers_email` ON `customers` (`email`);--> statement-breakpoint
CREATE TABLE `files` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`mime_type` text NOT NULL,
	`data` blob NOT NULL
);
--> statement-breakpoint
CREATE TABLE `fiscal_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`channel` text NOT NULL,
	`document_number` text NOT NULL,
	`authority_mark` text NOT NULL,
	`customer_sale_public_id` text,
	`invoice_public_id` text,
	FOREIGN KEY (`customer_sale_public_id`) REFERENCES `customer_sales`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`invoice_public_id`) REFERENCES `invoices`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fiscal_documents_public` ON `fiscal_documents` (`public_id`);--> statement-breakpoint
CREATE INDEX `fiscal_documents_sale` ON `fiscal_documents` (`customer_sale_public_id`);--> statement-breakpoint
CREATE INDEX `fiscal_documents_invoice` ON `fiscal_documents` (`invoice_public_id`);--> statement-breakpoint
CREATE TABLE `inventory_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`slug` text,
	`description` text,
	`parent_category_id` text,
	`sort_order` integer,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_cat_public` ON `inventory_categories` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_cat_name` ON `inventory_categories` (`name`);--> statement-breakpoint
CREATE TABLE `inventory_item_suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`public_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`supplier_id` text NOT NULL,
	`supplier_sku` text,
	`cost_price` real,
	`lead_time_days` real,
	`minimum_order_qty` real,
	`is_primary` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_item_sup_public` ON `inventory_item_suppliers` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_item_sup_item` ON `inventory_item_suppliers` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `inv_item_sup_supplier` ON `inventory_item_suppliers` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
	`tax_group_id` text,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_items_public` ON `inventory_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_items_sku` ON `inventory_items` (`sku`);--> statement-breakpoint
CREATE INDEX `inv_items_category` ON `inventory_items` (`category_id`);--> statement-breakpoint
CREATE TABLE `inventory_lots` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`inventory_item_id` text NOT NULL,
	`lot_number` text NOT NULL,
	`expiry_date` text,
	`quantity_received` real NOT NULL,
	`quantity_remaining` real NOT NULL,
	`received_at` integer NOT NULL,
	`source_type` text,
	`source_id` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_lots_public` ON `inventory_lots` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_lots_item` ON `inventory_lots` (`inventory_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_lots_number` ON `inventory_lots` (`inventory_item_id`,`lot_number`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `inv_lots_expiry` ON `inventory_lots` (`expiry_date`);--> statement-breakpoint
CREATE TABLE `inventory_serials` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`inventory_item_id` text NOT NULL,
	`serial_number` text NOT NULL,
	`status` text NOT NULL,
	`received_at` integer NOT NULL,
	`source_type` text,
	`source_id` text,
	`sold_at` integer,
	`sold_ref_type` text,
	`sold_ref_id` text,
	`warranty_months` integer,
	`warranty_until` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_serials_public` ON `inventory_serials` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_serials_item` ON `inventory_serials` (`inventory_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `inv_serials_number` ON `inventory_serials` (`inventory_item_id`,`serial_number`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `inv_serials_status` ON `inventory_serials` (`status`);--> statement-breakpoint
CREATE TABLE `inventory_stock_count_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`public_id` text NOT NULL,
	`stock_count_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`expected_quantity` real,
	`counted_quantity` real,
	`variance_quantity` real,
	`status` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_count_item_public` ON `inventory_stock_count_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_count_item_count` ON `inventory_stock_count_items` (`stock_count_id`);--> statement-breakpoint
CREATE INDEX `inv_count_item_item` ON `inventory_stock_count_items` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `inventory_stock_counts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`public_id` text NOT NULL,
	`count_number` text,
	`count_type` text,
	`location_id` text,
	`status` text,
	`scheduled_at` integer,
	`completed_at` integer,
	`notes` text,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_count_public` ON `inventory_stock_counts` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_count_status` ON `inventory_stock_counts` (`status`);--> statement-breakpoint
CREATE TABLE `inventory_stock_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`inventory_item_id` text NOT NULL,
	`movement_type` text NOT NULL,
	`quantity` real NOT NULL,
	`stock_before` real,
	`stock_after` real,
	`unit_cost` real,
	`reference_type` text,
	`reference_id` text,
	`batch_number` text,
	`expiry_date` text,
	`tracking_detail` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inv_mov_public` ON `inventory_stock_movements` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_mov_item` ON `inventory_stock_movements` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `inv_mov_type` ON `inventory_stock_movements` (`movement_type`);--> statement-breakpoint
CREATE TABLE `inventory_supplier_contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
CREATE UNIQUE INDEX `inv_sup_contact_public` ON `inventory_supplier_contacts` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_sup_contact_supplier` ON `inventory_supplier_contacts` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `inventory_suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
CREATE UNIQUE INDEX `inv_sup_public` ON `inventory_suppliers` (`public_id`);--> statement-breakpoint
CREATE INDEX `inv_sup_company` ON `inventory_suppliers` (`company_name`);--> statement-breakpoint
CREATE TABLE `invoice_sequences` (
	`id` text PRIMARY KEY NOT NULL,
	`series` text NOT NULL,
	`last_number` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_sequences_org_series` ON `invoice_sequences` (`series`);--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`source_type` text NOT NULL,
	`source_public_id` text NOT NULL,
	`source_sale_public_id` text,
	`series` text,
	`sequence_number` integer,
	`document_number` text,
	`cancelled_at` integer,
	`document_kind` text NOT NULL,
	`mydata_doc_type` text,
	`delivery_details` text,
	`related_invoice_public_id` text,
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
	`notice` text,
	FOREIGN KEY (`related_invoice_public_id`) REFERENCES `invoices`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_public` ON `invoices` (`public_id`);--> statement-breakpoint
CREATE INDEX `invoices_source` ON `invoices` (`source_type`,`source_public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_source_live` ON `invoices` (`source_type`,`source_public_id`) WHERE deleted_at is null;--> statement-breakpoint
CREATE INDEX `invoices_issue_date` ON `invoices` (`issue_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoices_series_number` ON `invoices` (`series`,`sequence_number`) WHERE series is not null;--> statement-breakpoint
CREATE TABLE `lead_activities` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`lead_public_id` text NOT NULL,
	`kind` text NOT NULL,
	`body` text,
	`happened_at` integer NOT NULL,
	FOREIGN KEY (`lead_public_id`) REFERENCES `leads`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `lead_act_public` ON `lead_activities` (`public_id`);--> statement-breakpoint
CREATE INDEX `lead_act_lead` ON `lead_activities` (`lead_public_id`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`title` text NOT NULL,
	`contact_name` text,
	`company_name` text,
	`phone` text,
	`email` text,
	`source` text,
	`stage` text NOT NULL,
	`value_estimate` real,
	`customer_public_id` text,
	`quote_public_id` text,
	`next_follow_up_at` text,
	`won_at` integer,
	`lost_at` integer,
	`lost_reason` text,
	`notes` text,
	FOREIGN KEY (`customer_public_id`) REFERENCES `customers`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `leads_public` ON `leads` (`public_id`);--> statement-breakpoint
CREATE INDEX `leads_stage` ON `leads` (`stage`);--> statement-breakpoint
CREATE INDEX `leads_followup` ON `leads` (`next_follow_up_at`);--> statement-breakpoint
CREATE TABLE `locations` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`code` text,
	`type` text NOT NULL,
	`address` text,
	`city` text,
	`postal_code` text,
	`region` text,
	`country` text,
	`phone` text,
	`email` text,
	`notes` text,
	`is_default` integer,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `locations_public` ON `locations` (`public_id`);--> statement-breakpoint
CREATE INDEX `locations_name` ON `locations` (`name`);--> statement-breakpoint
CREATE TABLE `mutation_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`client_mutation_id` text NOT NULL,
	`operation_name` text NOT NULL,
	`request_hash` text,
	`status` text DEFAULT 'completed' NOT NULL,
	`claimed_at` integer,
	`completed_at` integer,
	`result` text
);
--> statement-breakpoint
CREATE INDEX `mutation_receipts_org_cmid` ON `mutation_receipts` (`client_mutation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `mutation_receipts_org_operation_cmid` ON `mutation_receipts` (`operation_name`,`client_mutation_id`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`source` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text,
	`actions` text NOT NULL,
	`attention` text,
	`read_at` integer,
	`dismissed_at` integer,
	`dedupe_key` text
);
--> statement-breakpoint
CREATE INDEX `notifications_org_created` ON `notifications` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe` ON `notifications` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `personnel` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`full_name` text NOT NULL,
	`preferred_name` text,
	`official_title_uri` text,
	`official_title_code` text,
	`official_title_label_en` text,
	`official_title_label_el` text,
	`isco_code` text,
	`isco_group` text,
	`department` text,
	`location_id` text,
	`employment_type` text NOT NULL,
	`employment_status` text NOT NULL,
	`start_date` text,
	`end_date` text,
	`weekly_hours` real,
	`working_hours` text,
	`bookable_service_ids` text,
	`bookable_service_overrides` text,
	`calendar_color` text,
	`pay_type` text,
	`salary_amount` real,
	`hourly_rate` real,
	`email` text,
	`phone` text,
	`tax_id` text,
	`social_insurance_number` text,
	`emergency_contact_name` text,
	`emergency_contact_phone` text,
	`notes` text,
	`is_active` integer,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `personnel_public` ON `personnel` (`public_id`);--> statement-breakpoint
CREATE INDEX `personnel_full_name` ON `personnel` (`full_name`);--> statement-breakpoint
CREATE INDEX `personnel_status` ON `personnel` (`employment_status`);--> statement-breakpoint
CREATE INDEX `personnel_title` ON `personnel` (`official_title_code`);--> statement-breakpoint
CREATE TABLE `price_list_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`price_list_public_id` text NOT NULL,
	`catalog_item_public_id` text NOT NULL,
	`min_quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	FOREIGN KEY (`price_list_public_id`) REFERENCES `price_lists`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`catalog_item_public_id`) REFERENCES `products_services`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pli_public` ON `price_list_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `pli_list` ON `price_list_items` (`price_list_public_id`);--> statement-breakpoint
CREATE INDEX `pli_list_item` ON `price_list_items` (`price_list_public_id`,`catalog_item_public_id`);--> statement-breakpoint
CREATE TABLE `price_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`adjustment_percent` real,
	`prices_include_tax` integer DEFAULT true NOT NULL,
	`notes` text,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_lists_public` ON `price_lists` (`public_id`);--> statement-breakpoint
CREATE TABLE `product_inventory_components` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`product_service_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`component_type` text,
	`quantity_required` real NOT NULL,
	`unit_cost` real,
	`wastage_percent` real,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pic_public` ON `product_inventory_components` (`public_id`);--> statement-breakpoint
CREATE INDEX `pic_ps` ON `product_inventory_components` (`product_service_id`);--> statement-breakpoint
CREATE INDEX `pic_item` ON `product_inventory_components` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `product_service_bundle_components` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`parent_product_service_id` text NOT NULL,
	`child_product_service_id` text NOT NULL,
	`quantity_required` real NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `psbc_public` ON `product_service_bundle_components` (`public_id`);--> statement-breakpoint
CREATE INDEX `psbc_parent` ON `product_service_bundle_components` (`parent_product_service_id`);--> statement-breakpoint
CREATE INDEX `psbc_child` ON `product_service_bundle_components` (`child_product_service_id`);--> statement-breakpoint
CREATE TABLE `product_service_suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
CREATE UNIQUE INDEX `pss_public` ON `product_service_suppliers` (`public_id`);--> statement-breakpoint
CREATE INDEX `pss_ps` ON `product_service_suppliers` (`product_service_id`);--> statement-breakpoint
CREATE INDEX `pss_supplier` ON `product_service_suppliers` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `product_service_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
CREATE INDEX `pst_category` ON `product_service_templates` (`category_code`);--> statement-breakpoint
CREATE INDEX `pst_name` ON `product_service_templates` (`template_name`);--> statement-breakpoint
CREATE TABLE `products_services` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`template_public_id` text NOT NULL,
	`custom_name` text NOT NULL,
	`default_price` real,
	`vat_rate` real,
	`tax_group_id` text,
	`item_type` text,
	`unit_label` text,
	`location_id` text,
	`is_made_in_house` integer,
	`is_active` integer,
	`is_appointment_topic` integer,
	`appointment_duration_minutes` integer,
	`bookable_online` integer,
	`notes` text,
	`category_code` text,
	`category_label` text,
	`template_name` text,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ps_public` ON `products_services` (`public_id`);--> statement-breakpoint
CREATE INDEX `ps_template` ON `products_services` (`template_public_id`);--> statement-breakpoint
CREATE TABLE `purchase_order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`purchase_order_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`description` text,
	`quantity_ordered` real NOT NULL,
	`quantity_received` real,
	`unit_price` real,
	`discount_percent` real,
	`tax_rate` real,
	`line_total` real,
	`tax_group_id` text,
	`net_amount` real,
	`tax_amount` real,
	`taxes` text,
	`status` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `poi_public` ON `purchase_order_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `poi_po` ON `purchase_order_items` (`purchase_order_id`);--> statement-breakpoint
CREATE INDEX `poi_item` ON `purchase_order_items` (`inventory_item_id`);--> statement-breakpoint
CREATE TABLE `purchase_order_receipt_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`receipt_id` text NOT NULL,
	`purchase_order_item_id` text NOT NULL,
	`inventory_item_id` text NOT NULL,
	`quantity_received` real NOT NULL,
	`inspection_status` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pori_public` ON `purchase_order_receipt_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `pori_receipt` ON `purchase_order_receipt_items` (`receipt_id`);--> statement-breakpoint
CREATE INDEX `pori_po_item` ON `purchase_order_receipt_items` (`purchase_order_item_id`);--> statement-breakpoint
CREATE TABLE `purchase_order_receipts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`purchase_order_id` text NOT NULL,
	`status` text,
	`received_at` integer,
	`receipt_date` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `por_public` ON `purchase_order_receipts` (`public_id`);--> statement-breakpoint
CREATE INDEX `por_po` ON `purchase_order_receipts` (`purchase_order_id`);--> statement-breakpoint
CREATE TABLE `purchase_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`supplier_id` text NOT NULL,
	`kind` text DEFAULT 'order' NOT NULL,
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
	`approved_at` integer,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `po_public` ON `purchase_orders` (`public_id`);--> statement-breakpoint
CREATE INDEX `po_supplier` ON `purchase_orders` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `quote_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`quote_public_id` text NOT NULL,
	`catalog_item_public_id` text,
	`name` text NOT NULL,
	`quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	`discount_amount` real,
	`vat_rate` real,
	`line_total` real,
	`tax_group_id` text,
	`net_amount` real,
	`tax_amount` real,
	`taxes` text,
	`notes` text,
	FOREIGN KEY (`quote_public_id`) REFERENCES `quotes`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`catalog_item_public_id`) REFERENCES `products_services`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quote_items_public` ON `quote_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `quote_items_quote` ON `quote_items` (`quote_public_id`);--> statement-breakpoint
CREATE TABLE `quotes` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_public_id` text,
	`status` text NOT NULL,
	`issue_date` text,
	`valid_until` text,
	`currency` text,
	`subtotal` real,
	`vat_amount` real,
	`discount_amount` real,
	`total` real,
	`notes` text,
	`accepted_sale_public_id` text,
	`series` text,
	`sequence_number` integer,
	`document_number` text,
	`notice` text,
	`language` text,
	FOREIGN KEY (`customer_public_id`) REFERENCES `customers`(`public_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`accepted_sale_public_id`) REFERENCES `customer_sales`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_public` ON `quotes` (`public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_series_number` ON `quotes` (`series`,`sequence_number`) WHERE series is not null;--> statement-breakpoint
CREATE INDEX `quotes_customer` ON `quotes` (`customer_public_id`);--> statement-breakpoint
CREATE TABLE `recurring_expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`supplier_id` text,
	`amount` real NOT NULL,
	`cadence` text NOT NULL,
	`next_due_date` text NOT NULL,
	`is_active` integer,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recurring_expenses_public` ON `recurring_expenses` (`public_id`);--> statement-breakpoint
CREATE INDEX `recurring_expenses_next_due` ON `recurring_expenses` (`next_due_date`);--> statement-breakpoint
CREATE TABLE `register_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`public_id` text NOT NULL,
	`date` text NOT NULL,
	`location_id` text,
	`opening_cash` real,
	`cash_sales` real NOT NULL,
	`card_sales` real NOT NULL,
	`total_sales` real NOT NULL,
	`closing_cash` real NOT NULL,
	`notes` text,
	`currency` text,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reg_closures_public` ON `register_closures` (`public_id`);--> statement-breakpoint
CREATE INDEX `reg_closures_date` ON `register_closures` (`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reg_closures_date_loc_live` ON `register_closures` (`date`,`location_id`) WHERE deleted_at is null;--> statement-breakpoint
CREATE TABLE `rental_agreements` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`vehicle_id` text NOT NULL,
	`customer_id` text,
	`pickup_at` text NOT NULL,
	`expected_return_at` text NOT NULL,
	`actual_return_at` text,
	`pickup_mileage` real,
	`return_mileage` real,
	`daily_rate` real NOT NULL,
	`deposit_amount` real,
	`total_amount` real,
	`tax_group_id` text,
	`net_amount` real,
	`tax_amount` real,
	`taxes` text,
	`payment_status` text NOT NULL,
	`agreement_status` text NOT NULL,
	`pickup_location` text,
	`return_location` text,
	`damage_notes` text,
	`customer_sale_id` text,
	`notes` text,
	`is_active` integer,
	`currency` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rental_public` ON `rental_agreements` (`public_id`);--> statement-breakpoint
CREATE INDEX `rental_vehicle` ON `rental_agreements` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `rental_customer` ON `rental_agreements` (`customer_id`);--> statement-breakpoint
CREATE INDEX `rental_status` ON `rental_agreements` (`agreement_status`);--> statement-breakpoint
CREATE TABLE `repair_order_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`repair_order_id` text NOT NULL,
	`line_type` text NOT NULL,
	`product_service_id` text,
	`inventory_item_id` text,
	`description` text,
	`quantity` real NOT NULL,
	`unit_price` real NOT NULL,
	`discount_amount` real,
	`vat_rate` real,
	`line_total` real,
	`tax_group_id` text,
	`net_amount` real,
	`tax_amount` real,
	`taxes` text,
	`consumed_from_stock` integer,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roi_public` ON `repair_order_items` (`public_id`);--> statement-breakpoint
CREATE INDEX `roi_ro` ON `repair_order_items` (`repair_order_id`);--> statement-breakpoint
CREATE INDEX `roi_item` ON `repair_order_items` (`inventory_item_id`);--> statement-breakpoint
CREATE INDEX `roi_ps` ON `repair_order_items` (`product_service_id`);--> statement-breakpoint
CREATE TABLE `repair_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`vehicle_id` text NOT NULL,
	`customer_id` text,
	`status` text NOT NULL,
	`location_id` text,
	`opened_at` text,
	`closed_at` text,
	`mileage_at_service` real,
	`complaint` text,
	`diagnosis` text,
	`recommendation` text,
	`technician_id` text,
	`customer_sale_id` text,
	`subtotal_amount` real,
	`discount_amount` real,
	`vat_amount` real,
	`total_amount` real,
	`serial_number` text,
	`is_warranty_work` integer,
	`notes` text,
	`is_active` integer,
	`currency` text,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ro_public` ON `repair_orders` (`public_id`);--> statement-breakpoint
CREATE INDEX `ro_vehicle` ON `repair_orders` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `ro_customer` ON `repair_orders` (`customer_id`);--> statement-breakpoint
CREATE INDEX `ro_status` ON `repair_orders` (`status`);--> statement-breakpoint
CREATE TABLE `saved_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`name` text NOT NULL,
	`config` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `saved_reports_public` ON `saved_reports` (`public_id`);--> statement-breakpoint
CREATE TABLE `service_appointments` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`vehicle_id` text,
	`customer_id` text,
	`customer_name` text,
	`customer_phone` text,
	`customer_email` text,
	`personnel_public_id` text,
	`service_public_id` text,
	`duration_minutes` integer,
	`total_price` real,
	`source` text,
	`scheduled_start` text NOT NULL,
	`scheduled_end` text,
	`scheduled_start_utc` integer,
	`scheduled_end_utc` integer,
	`bay_label` text,
	`location_id` text,
	`status` text NOT NULL,
	`appointment_type` text NOT NULL,
	`notes` text,
	`repair_order_id` text,
	`is_active` integer,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `appt_public` ON `service_appointments` (`public_id`);--> statement-breakpoint
CREATE INDEX `appt_vehicle` ON `service_appointments` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `appt_personnel` ON `service_appointments` (`personnel_public_id`);--> statement-breakpoint
CREATE INDEX `appt_service` ON `service_appointments` (`service_public_id`);--> statement-breakpoint
CREATE INDEX `appt_start` ON `service_appointments` (`scheduled_start`);--> statement-breakpoint
CREATE INDEX `appt_status` ON `service_appointments` (`status`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`base_register_amount` real,
	`currency` text,
	`data` text
);
--> statement-breakpoint
CREATE TABLE `staff_availability` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`personnel_public_id` text NOT NULL,
	`kind` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`all_day` integer,
	`start_time` text,
	`end_time` text,
	`recurrence` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_availability_public` ON `staff_availability` (`public_id`);--> statement-breakpoint
CREATE INDEX `staff_availability_person` ON `staff_availability` (`personnel_public_id`);--> statement-breakpoint
CREATE TABLE `vehicle_check_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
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
CREATE UNIQUE INDEX `vehicle_check_ins_public` ON `vehicle_check_ins` (`public_id`);--> statement-breakpoint
CREATE INDEX `vehicle_check_ins_plate` ON `vehicle_check_ins` (`vehicle_plate`);--> statement-breakpoint
CREATE INDEX `vehicle_check_ins_related` ON `vehicle_check_ins` (`related_entity_type`,`related_public_id`);--> statement-breakpoint
CREATE TABLE `vehicle_sales_listings` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`vehicle_id` text NOT NULL,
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
	`tax_group_id` text,
	`sold_to_customer_id` text,
	`customer_sale_id` text,
	`description` text,
	`feature_points` text,
	`is_active` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vsl_public` ON `vehicle_sales_listings` (`public_id`);--> statement-breakpoint
CREATE INDEX `vsl_vehicle` ON `vehicle_sales_listings` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `vsl_status` ON `vehicle_sales_listings` (`listing_status`);--> statement-breakpoint
CREATE TABLE `vehicles` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`ownership` text NOT NULL,
	`customer_id` text,
	`vin` text,
	`license_plate` text,
	`location_id` text,
	`make` text NOT NULL,
	`model` text NOT NULL,
	`year` integer,
	`trim` text,
	`body_type` text,
	`fuel_type` text,
	`transmission` text,
	`color` text,
	`engine_size_cc` real,
	`engine_power_kw` real,
	`drive_type` text,
	`mileage` real,
	`mileage_updated_at` text,
	`first_registration_date` text,
	`next_service_due_date` text,
	`next_service_due_mileage` real,
	`mot_due_date` text,
	`insurance_expiry_date` text,
	`notes` text,
	`photo_keys` text,
	`is_active` integer,
	FOREIGN KEY (`location_id`) REFERENCES `locations`(`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `vehicles_public` ON `vehicles` (`public_id`);--> statement-breakpoint
CREATE INDEX `vehicles_customer` ON `vehicles` (`customer_id`);--> statement-breakpoint
CREATE INDEX `vehicles_vin` ON `vehicles` (`vin`);--> statement-breakpoint
CREATE INDEX `vehicles_plate` ON `vehicles` (`license_plate`);--> statement-breakpoint
CREATE INDEX `vehicles_ownership` ON `vehicles` (`ownership`);--> statement-breakpoint
CREATE TABLE `work_shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`personnel_public_id` text NOT NULL,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`break_minutes` integer,
	`hours` real NOT NULL,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `work_shifts_public` ON `work_shifts` (`public_id`);--> statement-breakpoint
CREATE INDEX `work_shifts_person` ON `work_shifts` (`personnel_public_id`,`date`);--> statement-breakpoint
CREATE INDEX `work_shifts_date` ON `work_shifts` (`date`);