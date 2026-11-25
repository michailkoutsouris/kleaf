CREATE TABLE `personnel` (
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
	`work_location` text,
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
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`location_id`) REFERENCES `locations`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `personnel_org` ON `personnel` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `personnel_public` ON `personnel` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `personnel_full_name` ON `personnel` (`organization_id`,`full_name`);--> statement-breakpoint
CREATE INDEX `personnel_status` ON `personnel` (`organization_id`,`employment_status`);--> statement-breakpoint
CREATE INDEX `personnel_title` ON `personnel` (`organization_id`,`official_title_code`);--> statement-breakpoint
CREATE TABLE `work_shifts` (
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
	`personnel_public_id` text NOT NULL,
	`date` text NOT NULL,
	`start_time` text NOT NULL,
	`end_time` text NOT NULL,
	`break_minutes` integer,
	`hours` real NOT NULL,
	`notes` text,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `work_shifts_org` ON `work_shifts` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `work_shifts_public` ON `work_shifts` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `work_shifts_person` ON `work_shifts` (`organization_id`,`personnel_public_id`,`date`);--> statement-breakpoint
CREATE INDEX `work_shifts_date` ON `work_shifts` (`organization_id`,`date`);