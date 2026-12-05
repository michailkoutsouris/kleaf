ALTER TABLE `agent_grants` ADD `enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `can_read` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `can_change` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `can_see_prices` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `areas` text DEFAULT '["stock"]' NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `expires_at` integer;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `daily_change_cap` integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `changes_on` text;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `changes_that_day` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `agent_grants` ADD `changes_total` integer DEFAULT 0 NOT NULL;