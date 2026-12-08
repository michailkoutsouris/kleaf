CREATE TABLE `bookings` (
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
CREATE INDEX `bookings_org` ON `bookings` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bookings_public` ON `bookings` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `bookings_platform_booking` ON `bookings` (`organization_id`,`platform_booking_id`);--> statement-breakpoint
CREATE INDEX `bookings_confirmation` ON `bookings` (`organization_id`,`platform_confirmation_code`);--> statement-breakpoint
CREATE INDEX `bookings_checkin` ON `bookings` (`organization_id`,`check_in_date`);