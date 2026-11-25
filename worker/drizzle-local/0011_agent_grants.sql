CREATE TABLE `agent_grants` (
	`id` text PRIMARY KEY NOT NULL,
	`organization_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer,
	`public_id` text NOT NULL,
	`agent_name` text NOT NULL,
	`token_hash` text NOT NULL,
	`client_label` text,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_grants_public` ON `agent_grants` (`organization_id`,`public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `agent_grants_token` ON `agent_grants` (`token_hash`);