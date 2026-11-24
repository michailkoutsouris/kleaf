CREATE TABLE "accommodation_config" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"business_name" text,
	"vat_number" text,
	"doy" text,
	"profession" text,
	"address" text,
	"environment_tax" double precision,
	"data" jsonb
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"supplier_id" text,
	"date" text,
	"amount" double precision,
	"paid_amount" double precision,
	"status" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "booking_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"booking_id" text NOT NULL,
	"document_type" text NOT NULL,
	"storage_key" text,
	"file_name" text,
	"file_size" double precision,
	"mime_type" text
);
--> statement-breakpoint
CREATE TABLE "bookings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"platform" text,
	"platform_booking_id" text,
	"platform_confirmation_code" text,
	"property_name" text,
	"listing_name" text,
	"guest_name" text,
	"guest_email" text,
	"guest_phone" text,
	"guest_tax_id" text,
	"guest_country" text,
	"check_in_date" text,
	"check_out_date" text,
	"num_guests" double precision,
	"num_nights" double precision,
	"total_price" double precision,
	"currency" text,
	"net_amount" double precision,
	"environment_tax" double precision,
	"guest_service_fee" double precision,
	"host_service_fee" double precision,
	"gross_revenue" double precision,
	"booking_status" text,
	"booking_date" text,
	"tax_submitted" boolean,
	"tax_submission_id" text,
	"tax_submitted_at" bigint,
	"mydata_income_submitted" boolean,
	"mydata_tax_submitted" boolean,
	"synced_at" bigint,
	"raw_payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "bug_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" text NOT NULL,
	"severity" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"calendar_id" text,
	"title" text NOT NULL,
	"description" text,
	"location" text,
	"start_at" text NOT NULL,
	"end_at" text,
	"all_day" boolean,
	"color" text,
	"notes" text,
	"recurrence" jsonb,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "calendar_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"title" text NOT NULL,
	"color" text NOT NULL,
	"default_visible" boolean,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "customer_sale_item_stock_impacts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"customer_sale_id" text NOT NULL,
	"customer_sale_item_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"quantity_consumed" double precision NOT NULL,
	"impact_source" text NOT NULL,
	"source_product_service_id" text,
	"source_product_service_public_id" text,
	"stock_movement_id" text,
	"stock_reversal_movement_id" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "customer_sale_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"customer_sale_id" text NOT NULL,
	"product_service_id" text,
	"product_service_public_id" text,
	"template_public_id" text,
	"quantity" double precision,
	"unit_price" double precision,
	"discount_amount" double precision,
	"line_total" double precision,
	"vat_rate" double precision,
	"notes" text,
	"name" text,
	"unit_label" text,
	"category_code" text,
	"category_label" text
);
--> statement-breakpoint
CREATE TABLE "customer_sales" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"customer_id" text,
	"customer_public_id" text,
	"sale_date" text,
	"amount" double precision,
	"payment_method" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"customer_type" text,
	"full_name" text NOT NULL,
	"company_name" text,
	"tax_id" text,
	"tax_office" text,
	"email" text,
	"phone" text,
	"country_code" text,
	"address" text,
	"city" text,
	"postal_code" text,
	"country" text,
	"customer_since" text,
	"last_purchase_date" text,
	"total_purchases" double precision,
	"total_visits" double precision,
	"average_purchase_value" double precision,
	"customer_segment" text,
	"preferred_contact_method" text,
	"marketing_consent" boolean,
	"avatar_key" text,
	"notes" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "domain_events" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"aggregate_type" text NOT NULL,
	"aggregate_id" text NOT NULL,
	"event_type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"published" boolean,
	"published_at" bigint
);
--> statement-breakpoint
CREATE TABLE "feature_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" text NOT NULL,
	"priority" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inventory_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"name" text NOT NULL,
	"slug" text,
	"description" text,
	"parent_category_id" text,
	"sort_order" integer,
	"is_active" boolean
);
--> statement-breakpoint
CREATE TABLE "inventory_item_suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"public_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"supplier_id" text NOT NULL,
	"supplier_sku" text,
	"cost_price" double precision,
	"lead_time_days" double precision,
	"minimum_order_qty" double precision,
	"is_primary" boolean
);
--> statement-breakpoint
CREATE TABLE "inventory_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"sku" text NOT NULL,
	"barcode" text,
	"barcode_type" text,
	"item_name" text NOT NULL,
	"item_name_en" text,
	"item_description" text,
	"category_id" text,
	"primary_supplier_id" text,
	"unit_of_measure" text,
	"cost_price" double precision,
	"retail_price" double precision,
	"wholesale_price" double precision,
	"current_stock" double precision,
	"reserved_stock" double precision,
	"minimum_stock" double precision,
	"reorder_quantity" double precision,
	"warehouse_location" text,
	"weight_kg" double precision,
	"track_stock" boolean,
	"allow_negative_stock" boolean,
	"storage_notes" text,
	"is_active" boolean
);
--> statement-breakpoint
CREATE TABLE "inventory_stock_count_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"public_id" text NOT NULL,
	"stock_count_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"expected_quantity" double precision,
	"counted_quantity" double precision,
	"variance_quantity" double precision,
	"status" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "inventory_stock_counts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"public_id" text NOT NULL,
	"count_number" text,
	"count_type" text,
	"status" text,
	"scheduled_at" bigint,
	"completed_at" bigint,
	"notes" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "inventory_stock_movements" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"inventory_item_id" text NOT NULL,
	"movement_type" text NOT NULL,
	"quantity" double precision NOT NULL,
	"stock_before" double precision,
	"stock_after" double precision,
	"unit_cost" double precision,
	"reference_type" text,
	"reference_id" text,
	"batch_number" text,
	"expiry_date" text,
	"notes" text,
	"performed_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "inventory_supplier_contacts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"supplier_id" text NOT NULL,
	"full_name" text NOT NULL,
	"role" text,
	"email" text,
	"phone" text,
	"mobile" text,
	"is_primary" boolean,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "inventory_suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"company_name" text NOT NULL,
	"trade_name" text,
	"tax_id" text,
	"tax_office" text,
	"phone" text,
	"mobile" text,
	"email" text,
	"website" text,
	"address" text,
	"city" text,
	"postal_code" text,
	"country" text,
	"payment_terms" text,
	"payment_method" text,
	"supplier_type" text,
	"credit_limit" double precision,
	"currency" text,
	"bank_name" text,
	"bank_iban" text,
	"rating" double precision,
	"avatar_key" text,
	"notes" text,
	"is_active" boolean
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"source_type" text NOT NULL,
	"source_public_id" text NOT NULL,
	"source_sale_public_id" text,
	"document_kind" text NOT NULL,
	"template" text NOT NULL,
	"language" text NOT NULL,
	"issue_date" text NOT NULL,
	"due_date" text,
	"currency" text NOT NULL,
	"payment_method" text,
	"issuer_snapshot" jsonb NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"line_items" jsonb NOT NULL,
	"totals" jsonb NOT NULL,
	"labels" jsonb NOT NULL,
	"source_metadata" jsonb,
	"notes" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "mutation_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"client_mutation_id" text NOT NULL,
	"device_id" text,
	"result" jsonb,
	"touched_sync_ids" jsonb,
	"entity_kinds" jsonb,
	"applied_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mydata_submissions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"booking_id" text,
	"mydata_mark" text,
	"mydata_uid" text,
	"mydata_auth_code" text,
	"submission_status" text,
	"payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "personnel" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"full_name" text NOT NULL,
	"preferred_name" text,
	"official_title_uri" text NOT NULL,
	"official_title_code" text NOT NULL,
	"official_title_label_en" text NOT NULL,
	"official_title_label_el" text NOT NULL,
	"isco_code" text NOT NULL,
	"isco_group" text,
	"department" text,
	"work_location" text,
	"employment_type" text NOT NULL,
	"employment_status" text NOT NULL,
	"start_date" text,
	"end_date" text,
	"weekly_hours" double precision,
	"pay_type" text,
	"salary_amount" double precision,
	"hourly_rate" double precision,
	"email" text,
	"phone" text,
	"tax_id" text,
	"social_insurance_number" text,
	"emergency_contact_name" text,
	"emergency_contact_phone" text,
	"notes" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "platform_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"public_id" text NOT NULL,
	"platform" text NOT NULL,
	"external_account_id" text,
	"account_email" text,
	"access_token" text,
	"refresh_token" text,
	"token_expires_at" bigint,
	"gmail_access_token" text,
	"gmail_refresh_token" text,
	"gmail_sync_enabled" boolean,
	"gmail_last_sync_at" bigint,
	"gmail_last_email_date" bigint,
	"gmail_sync_interval" text,
	"is_active" boolean,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "platform_sync_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"credential_id" text,
	"platform" text,
	"trigger" text,
	"status" text,
	"message" text,
	"payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "platform_webhooks" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"credential_id" text,
	"platform" text NOT NULL,
	"webhook_type" text,
	"webhook_url" text,
	"webhook_secret" text,
	"platform_webhook_id" text,
	"is_active" boolean,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "processed_emails" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"credential_id" text,
	"message_id" text NOT NULL,
	"thread_id" text,
	"subject" text,
	"processed_at" bigint NOT NULL,
	"payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "product_inventory_components" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"product_service_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"component_type" text,
	"quantity_required" double precision NOT NULL,
	"unit_cost" double precision,
	"wastage_percent" double precision,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "product_service_bundle_components" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"parent_product_service_id" text NOT NULL,
	"child_product_service_id" text NOT NULL,
	"quantity_required" double precision NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "product_service_suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"product_service_id" text NOT NULL,
	"supplier_id" text NOT NULL,
	"supplier_sku" text,
	"cost_price" double precision,
	"lead_time_days" double precision,
	"minimum_order_qty" double precision,
	"is_primary" boolean,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "product_service_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"category_code" text NOT NULL,
	"category_label" text NOT NULL,
	"template_name" text NOT NULL,
	"sector_code" text,
	"sector_label" text,
	"item_type" text,
	"vat_rate" double precision,
	"unit_label" text,
	"is_custom" boolean,
	"is_active" boolean,
	"description" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint
);
--> statement-breakpoint
CREATE TABLE "products_services" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"template_id" text,
	"template_public_id" text NOT NULL,
	"custom_name" text NOT NULL,
	"default_price" double precision,
	"vat_rate" double precision,
	"item_type" text,
	"unit_label" text,
	"linked_inventory_item_id" text,
	"linked_inventory_item_public_id" text,
	"is_made_in_house" boolean,
	"is_active" boolean,
	"is_potential_sale" boolean,
	"notes" text,
	"category_code" text,
	"category_label" text,
	"template_name" text
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"theme" text,
	"language" text,
	"border_radius" text,
	"pinned_operations" jsonb,
	"avatar_key" text,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"purchase_order_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"description" text,
	"quantity_ordered" double precision NOT NULL,
	"quantity_received" double precision,
	"unit_price" double precision,
	"discount_percent" double precision,
	"tax_rate" double precision,
	"line_total" double precision,
	"status" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "purchase_order_receipt_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"receipt_id" text NOT NULL,
	"purchase_order_item_id" text NOT NULL,
	"inventory_item_id" text NOT NULL,
	"quantity_received" double precision NOT NULL,
	"inspection_status" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "purchase_order_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"purchase_order_id" text NOT NULL,
	"status" text,
	"received_at" bigint,
	"receipt_date" text,
	"notes" text,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"supplier_id" text NOT NULL,
	"status" text,
	"order_date" text,
	"expected_delivery_date" text,
	"received_date" text,
	"notes" text,
	"internal_notes" text,
	"payment_status" text,
	"payment_method" text,
	"payment_reference" text,
	"shipping_address" text,
	"subtotal" double precision,
	"tax_amount" double precision,
	"shipping_cost" double precision,
	"discount_amount" double precision,
	"currency" text,
	"total_amount" double precision,
	"paid_amount" double precision,
	"created_by_user_id" text,
	"approved_by_user_id" text,
	"approved_at" bigint
);
--> statement-breakpoint
CREATE TABLE "register_closures" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"public_id" text NOT NULL,
	"date" text NOT NULL,
	"opening_cash" double precision,
	"cash_sales" double precision NOT NULL,
	"card_sales" double precision NOT NULL,
	"total_sales" double precision NOT NULL,
	"closing_cash" double precision NOT NULL,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "rental_agreements" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"vehicle_id" text NOT NULL,
	"vehicle_public_id" text,
	"customer_id" text,
	"customer_public_id" text,
	"pickup_at" text NOT NULL,
	"expected_return_at" text NOT NULL,
	"actual_return_at" text,
	"pickup_mileage" double precision,
	"return_mileage" double precision,
	"daily_rate" double precision NOT NULL,
	"deposit_amount" double precision,
	"total_amount" double precision,
	"payment_status" text NOT NULL,
	"agreement_status" text NOT NULL,
	"pickup_location" text,
	"return_location" text,
	"damage_notes" text,
	"customer_sale_id" text,
	"customer_sale_public_id" text,
	"notes" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "repair_order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"repair_order_id" text NOT NULL,
	"line_type" text NOT NULL,
	"product_service_id" text,
	"product_service_public_id" text,
	"inventory_item_id" text,
	"inventory_item_public_id" text,
	"description" text,
	"quantity" double precision NOT NULL,
	"unit_price" double precision NOT NULL,
	"discount_amount" double precision,
	"vat_rate" double precision,
	"line_total" double precision,
	"consumed_from_stock" boolean,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "repair_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"vehicle_id" text NOT NULL,
	"vehicle_public_id" text,
	"customer_id" text,
	"customer_public_id" text,
	"status" text NOT NULL,
	"opened_at" text,
	"closed_at" text,
	"mileage_at_service" double precision,
	"complaint" text,
	"diagnosis" text,
	"recommendation" text,
	"technician_user_id" text,
	"technician_name" text,
	"customer_sale_id" text,
	"customer_sale_public_id" text,
	"subtotal_amount" double precision,
	"discount_amount" double precision,
	"vat_amount" double precision,
	"total_amount" double precision,
	"notes" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "reset_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"attempted_at" bigint NOT NULL,
	"ip_address" text
);
--> statement-breakpoint
CREATE TABLE "sales" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"customer_id" text,
	"date" text,
	"pos_amount" double precision,
	"total_amount" double precision,
	"register_amount" double precision
);
--> statement-breakpoint
CREATE TABLE "service_appointments" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"vehicle_id" text NOT NULL,
	"vehicle_public_id" text,
	"customer_id" text,
	"customer_public_id" text,
	"scheduled_start" text NOT NULL,
	"scheduled_end" text,
	"bay_label" text,
	"assigned_technician_user_id" text,
	"assigned_technician_name" text,
	"status" text NOT NULL,
	"appointment_type" text NOT NULL,
	"notes" text,
	"repair_order_id" text,
	"repair_order_public_id" text,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"base_register_amount" double precision,
	"currency" text,
	"data" jsonb
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"name" text NOT NULL,
	"tax_id" text,
	"phone" text,
	"email" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "tax_submissions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"booking_id" text,
	"mydata_mark" text,
	"mydata_uid" text,
	"status" text,
	"payload" jsonb
);
--> statement-breakpoint
CREATE TABLE "user_events" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text,
	"session_id" text,
	"type" text NOT NULL,
	"severity" text NOT NULL,
	"payload" jsonb,
	"created_at" bigint NOT NULL,
	"read_at" bigint,
	"dismissed_at" bigint
);
--> statement-breakpoint
CREATE TABLE "user_mutation_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"client_mutation_id" text NOT NULL,
	"device_id" text,
	"result" jsonb,
	"applied_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vehicle_sales_listings" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"vehicle_id" text NOT NULL,
	"vehicle_public_id" text,
	"acquisition_cost" double precision,
	"acquisition_date" text,
	"acquisition_source" text,
	"trade_in_vehicle_id" text,
	"asking_price" double precision,
	"minimum_price" double precision,
	"listing_status" text NOT NULL,
	"listed_at" text,
	"sold_at" text,
	"sold_price" double precision,
	"sold_to_customer_id" text,
	"sold_to_customer_public_id" text,
	"customer_sale_id" text,
	"customer_sale_public_id" text,
	"description" text,
	"feature_points" jsonb,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"public_id" text NOT NULL,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"ownership" text NOT NULL,
	"customer_id" text,
	"customer_public_id" text,
	"vin" text,
	"license_plate" text,
	"make" text NOT NULL,
	"model" text NOT NULL,
	"year" integer,
	"trim" text,
	"body_type" text,
	"fuel_type" text,
	"transmission" text,
	"color" text,
	"engine_size_cc" double precision,
	"engine_power_kw" double precision,
	"drive_type" text,
	"mileage" double precision,
	"mileage_updated_at" text,
	"first_registration_date" text,
	"next_service_due_date" text,
	"next_service_due_mileage" double precision,
	"mot_due_date" text,
	"insurance_expiry_date" text,
	"notes" text,
	"photo_keys" jsonb,
	"is_active" boolean,
	"created_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint,
	"sync_id" text,
	"version" integer,
	"updated_by_user_id" text,
	"deleted_at" bigint,
	"deleted_by_user_id" text,
	"webhook_id" text,
	"event_type" text,
	"platform_event_id" text,
	"booking_id" text,
	"processed" boolean,
	"received_at" bigint,
	"payload" jsonb
);
--> statement-breakpoint
CREATE INDEX "accommodation_org" ON "accommodation_config" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "bills_org" ON "bills" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "bills_supplier" ON "bills" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "bills_date" ON "bills" USING btree ("organization_id","date");--> statement-breakpoint
CREATE INDEX "booking_docs_org" ON "booking_documents" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "booking_docs_booking" ON "booking_documents" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "bookings_org" ON "bookings" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_public" ON "bookings" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "bookings_platform_booking" ON "bookings" USING btree ("organization_id","platform_booking_id");--> statement-breakpoint
CREATE INDEX "bookings_confirmation" ON "bookings" USING btree ("organization_id","platform_confirmation_code");--> statement-breakpoint
CREATE INDEX "bookings_checkin" ON "bookings" USING btree ("organization_id","check_in_date");--> statement-breakpoint
CREATE INDEX "bug_reports_org" ON "bug_reports" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "bug_reports_user" ON "bug_reports" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "bug_reports_status" ON "bug_reports" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "cal_events_org" ON "calendar_events" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cal_events_public" ON "calendar_events" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "cal_events_start" ON "calendar_events" USING btree ("organization_id","start_at");--> statement-breakpoint
CREATE INDEX "cal_sources_org" ON "calendar_sources" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cal_sources_public" ON "calendar_sources" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "csisi_org" ON "customer_sale_item_stock_impacts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "csisi_public" ON "customer_sale_item_stock_impacts" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "csisi_sale" ON "customer_sale_item_stock_impacts" USING btree ("customer_sale_id");--> statement-breakpoint
CREATE INDEX "csisi_sale_item" ON "customer_sale_item_stock_impacts" USING btree ("customer_sale_item_id");--> statement-breakpoint
CREATE INDEX "csisi_item" ON "customer_sale_item_stock_impacts" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "csi_org" ON "customer_sale_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "csi_public" ON "customer_sale_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "csi_sale" ON "customer_sale_items" USING btree ("customer_sale_id");--> statement-breakpoint
CREATE INDEX "csi_ps" ON "customer_sale_items" USING btree ("product_service_id");--> statement-breakpoint
CREATE INDEX "cust_sales_org" ON "customer_sales" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cust_sales_public" ON "customer_sales" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "cust_sales_customer" ON "customer_sales" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customers_org" ON "customers" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_public" ON "customers" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "customers_full_name" ON "customers" USING btree ("organization_id","full_name");--> statement-breakpoint
CREATE INDEX "customers_email" ON "customers" USING btree ("organization_id","email");--> statement-breakpoint
CREATE INDEX "domain_events_org" ON "domain_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "domain_events_aggregate" ON "domain_events" USING btree ("aggregate_type","aggregate_id");--> statement-breakpoint
CREATE INDEX "domain_events_published" ON "domain_events" USING btree ("published");--> statement-breakpoint
CREATE INDEX "feature_req_org" ON "feature_requests" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "feature_req_user" ON "feature_requests" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "feature_req_status" ON "feature_requests" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "inv_cat_org" ON "inventory_categories" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_cat_public" ON "inventory_categories" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_cat_name" ON "inventory_categories" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "inv_item_sup_org" ON "inventory_item_suppliers" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_item_sup_public" ON "inventory_item_suppliers" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_item_sup_item" ON "inventory_item_suppliers" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "inv_item_sup_supplier" ON "inventory_item_suppliers" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "inv_items_org" ON "inventory_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_items_public" ON "inventory_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_items_sku" ON "inventory_items" USING btree ("organization_id","sku");--> statement-breakpoint
CREATE INDEX "inv_items_category" ON "inventory_items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "inv_count_item_org" ON "inventory_stock_count_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_count_item_public" ON "inventory_stock_count_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_count_item_count" ON "inventory_stock_count_items" USING btree ("stock_count_id");--> statement-breakpoint
CREATE INDEX "inv_count_item_item" ON "inventory_stock_count_items" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "inv_count_org" ON "inventory_stock_counts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_count_public" ON "inventory_stock_counts" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_count_status" ON "inventory_stock_counts" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "inv_mov_org" ON "inventory_stock_movements" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_mov_public" ON "inventory_stock_movements" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_mov_item" ON "inventory_stock_movements" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "inv_mov_type" ON "inventory_stock_movements" USING btree ("organization_id","movement_type");--> statement-breakpoint
CREATE INDEX "inv_sup_contact_org" ON "inventory_supplier_contacts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_sup_contact_public" ON "inventory_supplier_contacts" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_sup_contact_supplier" ON "inventory_supplier_contacts" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "inv_sup_org" ON "inventory_suppliers" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inv_sup_public" ON "inventory_suppliers" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "inv_sup_company" ON "inventory_suppliers" USING btree ("organization_id","company_name");--> statement-breakpoint
CREATE INDEX "invoices_org" ON "invoices" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_public" ON "invoices" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "invoices_source" ON "invoices" USING btree ("organization_id","source_type","source_public_id");--> statement-breakpoint
CREATE INDEX "invoices_issue_date" ON "invoices" USING btree ("organization_id","issue_date");--> statement-breakpoint
CREATE UNIQUE INDEX "mutation_receipts_org_cmid" ON "mutation_receipts" USING btree ("organization_id","client_mutation_id");--> statement-breakpoint
CREATE INDEX "mydata_sub_org" ON "mydata_submissions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "mydata_sub_booking" ON "mydata_submissions" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "mydata_sub_status" ON "mydata_submissions" USING btree ("submission_status");--> statement-breakpoint
CREATE INDEX "personnel_org" ON "personnel" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "personnel_public" ON "personnel" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "personnel_full_name" ON "personnel" USING btree ("organization_id","full_name");--> statement-breakpoint
CREATE INDEX "personnel_status" ON "personnel" USING btree ("organization_id","employment_status");--> statement-breakpoint
CREATE INDEX "personnel_title" ON "personnel" USING btree ("organization_id","official_title_code");--> statement-breakpoint
CREATE INDEX "plat_cred_org" ON "platform_credentials" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plat_cred_public" ON "platform_credentials" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "plat_cred_platform" ON "platform_credentials" USING btree ("organization_id","platform");--> statement-breakpoint
CREATE INDEX "plat_sync_org" ON "platform_sync_logs" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "plat_sync_cred" ON "platform_sync_logs" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "plat_wh_org" ON "platform_webhooks" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "plat_wh_cred" ON "platform_webhooks" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "plat_wh_platform" ON "platform_webhooks" USING btree ("organization_id","platform");--> statement-breakpoint
CREATE INDEX "proc_emails_org" ON "processed_emails" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "proc_emails_message" ON "processed_emails" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "proc_emails_cred" ON "processed_emails" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "pic_org" ON "product_inventory_components" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pic_public" ON "product_inventory_components" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "pic_ps" ON "product_inventory_components" USING btree ("product_service_id");--> statement-breakpoint
CREATE INDEX "pic_item" ON "product_inventory_components" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "psbc_org" ON "product_service_bundle_components" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "psbc_public" ON "product_service_bundle_components" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "psbc_parent" ON "product_service_bundle_components" USING btree ("parent_product_service_id");--> statement-breakpoint
CREATE INDEX "psbc_child" ON "product_service_bundle_components" USING btree ("child_product_service_id");--> statement-breakpoint
CREATE INDEX "pss_org" ON "product_service_suppliers" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pss_public" ON "product_service_suppliers" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "pss_ps" ON "product_service_suppliers" USING btree ("product_service_id");--> statement-breakpoint
CREATE INDEX "pss_supplier" ON "product_service_suppliers" USING btree ("supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pst_public" ON "product_service_templates" USING btree ("public_id");--> statement-breakpoint
CREATE INDEX "pst_category" ON "product_service_templates" USING btree ("category_code");--> statement-breakpoint
CREATE INDEX "pst_name" ON "product_service_templates" USING btree ("template_name");--> statement-breakpoint
CREATE INDEX "ps_org" ON "products_services" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ps_public" ON "products_services" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "ps_template" ON "products_services" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "ps_template_public" ON "products_services" USING btree ("organization_id","template_public_id");--> statement-breakpoint
CREATE INDEX "ps_linked_item" ON "products_services" USING btree ("linked_inventory_item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_user" ON "profiles" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "poi_org" ON "purchase_order_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "poi_public" ON "purchase_order_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "poi_po" ON "purchase_order_items" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "poi_item" ON "purchase_order_items" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "pori_org" ON "purchase_order_receipt_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "pori_public" ON "purchase_order_receipt_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "pori_receipt" ON "purchase_order_receipt_items" USING btree ("receipt_id");--> statement-breakpoint
CREATE INDEX "pori_po_item" ON "purchase_order_receipt_items" USING btree ("purchase_order_item_id");--> statement-breakpoint
CREATE INDEX "por_org" ON "purchase_order_receipts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "por_public" ON "purchase_order_receipts" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "por_po" ON "purchase_order_receipts" USING btree ("purchase_order_id");--> statement-breakpoint
CREATE INDEX "po_org" ON "purchase_orders" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "po_public" ON "purchase_orders" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "po_supplier" ON "purchase_orders" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "reg_closures_org" ON "register_closures" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reg_closures_public" ON "register_closures" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "reg_closures_sync" ON "register_closures" USING btree ("organization_id","sync_id");--> statement-breakpoint
CREATE INDEX "reg_closures_date" ON "register_closures" USING btree ("organization_id","date");--> statement-breakpoint
CREATE INDEX "rental_org" ON "rental_agreements" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rental_public" ON "rental_agreements" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "rental_vehicle" ON "rental_agreements" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "rental_customer" ON "rental_agreements" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "rental_status" ON "rental_agreements" USING btree ("organization_id","agreement_status");--> statement-breakpoint
CREATE INDEX "roi_org" ON "repair_order_items" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "roi_public" ON "repair_order_items" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "roi_ro" ON "repair_order_items" USING btree ("repair_order_id");--> statement-breakpoint
CREATE INDEX "roi_item" ON "repair_order_items" USING btree ("inventory_item_id");--> statement-breakpoint
CREATE INDEX "roi_ps" ON "repair_order_items" USING btree ("product_service_id");--> statement-breakpoint
CREATE INDEX "ro_org" ON "repair_orders" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ro_public" ON "repair_orders" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "ro_vehicle" ON "repair_orders" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "ro_customer" ON "repair_orders" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "ro_status" ON "repair_orders" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "reset_attempts_email" ON "reset_attempts" USING btree ("email");--> statement-breakpoint
CREATE INDEX "reset_attempts_attempted_at" ON "reset_attempts" USING btree ("attempted_at");--> statement-breakpoint
CREATE INDEX "sales_org" ON "sales" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "sales_customer" ON "sales" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "sales_date" ON "sales" USING btree ("organization_id","date");--> statement-breakpoint
CREATE INDEX "appt_org" ON "service_appointments" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "appt_public" ON "service_appointments" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "appt_vehicle" ON "service_appointments" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "appt_start" ON "service_appointments" USING btree ("organization_id","scheduled_start");--> statement-breakpoint
CREATE INDEX "appt_status" ON "service_appointments" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "settings_org" ON "settings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "suppliers_org" ON "suppliers" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "suppliers_name" ON "suppliers" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "tax_sub_org" ON "tax_submissions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "tax_sub_booking" ON "tax_submissions" USING btree ("booking_id");--> statement-breakpoint
CREATE INDEX "tax_sub_mark" ON "tax_submissions" USING btree ("mydata_mark");--> statement-breakpoint
CREATE INDEX "user_events_user" ON "user_events" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_events_user_created" ON "user_events" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "user_events_user_read" ON "user_events" USING btree ("user_id","read_at");--> statement-breakpoint
CREATE UNIQUE INDEX "user_mutation_receipts_user_cmid" ON "user_mutation_receipts" USING btree ("user_id","client_mutation_id");--> statement-breakpoint
CREATE INDEX "user_mutation_receipts_applied_at" ON "user_mutation_receipts" USING btree ("applied_at");--> statement-breakpoint
CREATE INDEX "vsl_org" ON "vehicle_sales_listings" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vsl_public" ON "vehicle_sales_listings" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "vsl_vehicle" ON "vehicle_sales_listings" USING btree ("vehicle_id");--> statement-breakpoint
CREATE INDEX "vsl_status" ON "vehicle_sales_listings" USING btree ("organization_id","listing_status");--> statement-breakpoint
CREATE INDEX "vehicles_org" ON "vehicles" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_public" ON "vehicles" USING btree ("organization_id","public_id");--> statement-breakpoint
CREATE INDEX "vehicles_customer" ON "vehicles" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "vehicles_vin" ON "vehicles" USING btree ("organization_id","vin");--> statement-breakpoint
CREATE INDEX "vehicles_plate" ON "vehicles" USING btree ("organization_id","license_plate");--> statement-breakpoint
CREATE INDEX "vehicles_ownership" ON "vehicles" USING btree ("organization_id","ownership");--> statement-breakpoint
CREATE INDEX "wh_events_org" ON "webhook_events" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "wh_events_webhook" ON "webhook_events" USING btree ("webhook_id");--> statement-breakpoint
CREATE INDEX "wh_events_platform_event" ON "webhook_events" USING btree ("platform_event_id");