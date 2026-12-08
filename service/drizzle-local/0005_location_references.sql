PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_repair_orders` (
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
	`customer_id` text,
	`customer_public_id` text,
	`status` text NOT NULL,
	`location_id` text,
	`opened_at` text,
	`closed_at` text,
	`mileage_at_service` real,
	`complaint` text,
	`diagnosis` text,
	`recommendation` text,
	`technician_user_id` text,
	`technician_name` text,
	`customer_sale_id` text,
	`customer_sale_public_id` text,
	`subtotal_amount` real,
	`discount_amount` real,
	`vat_amount` real,
	`total_amount` real,
	`serial_number` text,
	`is_warranty_work` integer,
	`notes` text,
	`is_active` integer,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_repair_orders`("id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "vehicle_id", "vehicle_public_id", "customer_id", "customer_public_id", "status", "location_id", "opened_at", "closed_at", "mileage_at_service", "complaint", "diagnosis", "recommendation", "technician_user_id", "technician_name", "customer_sale_id", "customer_sale_public_id", "subtotal_amount", "discount_amount", "vat_amount", "total_amount", "serial_number", "is_warranty_work", "notes", "is_active", "created_by_user_id") SELECT "id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "vehicle_id", "vehicle_public_id", "customer_id", "customer_public_id", "status", "location_id", "opened_at", "closed_at", "mileage_at_service", "complaint", "diagnosis", "recommendation", "technician_user_id", "technician_name", "customer_sale_id", "customer_sale_public_id", "subtotal_amount", "discount_amount", "vat_amount", "total_amount", "serial_number", "is_warranty_work", "notes", "is_active", "created_by_user_id" FROM `repair_orders`;--> statement-breakpoint
DROP TABLE `repair_orders`;--> statement-breakpoint
ALTER TABLE `__new_repair_orders` RENAME TO `repair_orders`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `ro_org` ON `repair_orders` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `ro_public` ON `repair_orders` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `ro_vehicle` ON `repair_orders` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `ro_customer` ON `repair_orders` (`customer_id`);--> statement-breakpoint
CREATE INDEX `ro_status` ON `repair_orders` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `__new_service_appointments` (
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
	`vehicle_id` text,
	`vehicle_public_id` text,
	`customer_id` text,
	`customer_public_id` text,
	`customer_name` text,
	`customer_phone` text,
	`customer_email` text,
	`personnel_public_id` text,
	`service_public_id` text,
	`duration_minutes` integer,
	`total_price` real,
	`source` text,
	`public_manage_token` text,
	`scheduled_start` text NOT NULL,
	`scheduled_end` text,
	`scheduled_start_utc` integer,
	`scheduled_end_utc` integer,
	`bay_label` text,
	`location_id` text,
	`assigned_technician_user_id` text,
	`assigned_technician_name` text,
	`status` text NOT NULL,
	`appointment_type` text NOT NULL,
	`notes` text,
	`repair_order_id` text,
	`repair_order_public_id` text,
	`is_active` integer,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_service_appointments`("id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "vehicle_id", "vehicle_public_id", "customer_id", "customer_public_id", "customer_name", "customer_phone", "customer_email", "personnel_public_id", "service_public_id", "duration_minutes", "total_price", "source", "public_manage_token", "scheduled_start", "scheduled_end", "scheduled_start_utc", "scheduled_end_utc", "bay_label", "location_id", "assigned_technician_user_id", "assigned_technician_name", "status", "appointment_type", "notes", "repair_order_id", "repair_order_public_id", "is_active", "created_by_user_id") SELECT "id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "vehicle_id", "vehicle_public_id", "customer_id", "customer_public_id", "customer_name", "customer_phone", "customer_email", "personnel_public_id", "service_public_id", "duration_minutes", "total_price", "source", "public_manage_token", "scheduled_start", "scheduled_end", "scheduled_start_utc", "scheduled_end_utc", "bay_label", "location_id", "assigned_technician_user_id", "assigned_technician_name", "status", "appointment_type", "notes", "repair_order_id", "repair_order_public_id", "is_active", "created_by_user_id" FROM `service_appointments`;--> statement-breakpoint
DROP TABLE `service_appointments`;--> statement-breakpoint
ALTER TABLE `__new_service_appointments` RENAME TO `service_appointments`;--> statement-breakpoint
CREATE INDEX `appt_org` ON `service_appointments` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `appt_public` ON `service_appointments` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `appt_vehicle` ON `service_appointments` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `appt_personnel` ON `service_appointments` (`organization_id`,`personnel_public_id`);--> statement-breakpoint
CREATE INDEX `appt_service` ON `service_appointments` (`organization_id`,`service_public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `appt_manage_token` ON `service_appointments` (`public_manage_token`);--> statement-breakpoint
CREATE INDEX `appt_start` ON `service_appointments` (`organization_id`,`scheduled_start`);--> statement-breakpoint
CREATE INDEX `appt_status` ON `service_appointments` (`organization_id`,`status`);--> statement-breakpoint
CREATE TABLE `__new_vehicles` (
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
	`ownership` text NOT NULL,
	`customer_id` text,
	`customer_public_id` text,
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
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_vehicles`("id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "ownership", "customer_id", "customer_public_id", "vin", "license_plate", "location_id", "make", "model", "year", "trim", "body_type", "fuel_type", "transmission", "color", "engine_size_cc", "engine_power_kw", "drive_type", "mileage", "mileage_updated_at", "first_registration_date", "next_service_due_date", "next_service_due_mileage", "mot_due_date", "insurance_expiry_date", "notes", "photo_keys", "is_active", "created_by_user_id") SELECT "id", "organization_id", "created_at", "updated_at", "public_id", "sync_id", "version", "updated_by_user_id", "deleted_at", "deleted_by_user_id", "ownership", "customer_id", "customer_public_id", "vin", "license_plate", "location_id", "make", "model", "year", "trim", "body_type", "fuel_type", "transmission", "color", "engine_size_cc", "engine_power_kw", "drive_type", "mileage", "mileage_updated_at", "first_registration_date", "next_service_due_date", "next_service_due_mileage", "mot_due_date", "insurance_expiry_date", "notes", "photo_keys", "is_active", "created_by_user_id" FROM `vehicles`;--> statement-breakpoint
DROP TABLE `vehicles`;--> statement-breakpoint
ALTER TABLE `__new_vehicles` RENAME TO `vehicles`;--> statement-breakpoint
CREATE INDEX `vehicles_org` ON `vehicles` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `vehicles_public` ON `vehicles` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `vehicles_customer` ON `vehicles` (`customer_id`);--> statement-breakpoint
CREATE INDEX `vehicles_vin` ON `vehicles` (`organization_id`,`vin`);--> statement-breakpoint
CREATE INDEX `vehicles_plate` ON `vehicles` (`organization_id`,`license_plate`);--> statement-breakpoint
CREATE INDEX `vehicles_ownership` ON `vehicles` (`organization_id`,`ownership`);