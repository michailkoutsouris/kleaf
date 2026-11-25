CREATE TABLE `calendar_events` (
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
	`is_active` integer,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `cal_events_org` ON `calendar_events` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `cal_events_public` ON `calendar_events` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `cal_events_start` ON `calendar_events` (`organization_id`,`start_at`);--> statement-breakpoint
CREATE TABLE `calendar_sources` (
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
	`title` text NOT NULL,
	`color` text NOT NULL,
	`default_visible` integer,
	`is_active` integer,
	`created_by_user_id` text
);
--> statement-breakpoint
CREATE INDEX `cal_sources_org` ON `calendar_sources` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `cal_sources_public` ON `calendar_sources` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE TABLE `lead_activities` (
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
	`lead_public_id` text NOT NULL,
	`kind` text NOT NULL,
	`body` text,
	`happened_at` integer NOT NULL,
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`lead_public_id`) REFERENCES `leads`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `lead_act_org` ON `lead_activities` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `lead_act_public` ON `lead_activities` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `lead_act_lead` ON `lead_activities` (`organization_id`,`lead_public_id`);--> statement-breakpoint
CREATE TABLE `leads` (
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
	`created_by_user_id` text,
	FOREIGN KEY (`organization_id`,`customer_public_id`) REFERENCES `customers`(`organization_id`,`public_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `leads_org` ON `leads` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `leads_public` ON `leads` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `leads_stage` ON `leads` (`organization_id`,`stage`);--> statement-breakpoint
CREATE INDEX `leads_followup` ON `leads` (`organization_id`,`next_follow_up_at`);