CREATE TABLE `locations` (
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
CREATE INDEX `locations_org` ON `locations` (`organization_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `locations_public` ON `locations` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE INDEX `locations_name` ON `locations` (`organization_id`,`name`);