ALTER TABLE `customer_sales` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `register_closures` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `rental_agreements` ADD `currency` text;--> statement-breakpoint
ALTER TABLE `repair_orders` ADD `currency` text;--> statement-breakpoint
-- The records made before this version were in the business currency they were upgraded under.
UPDATE `customer_sales` SET `currency` = (SELECT `currency` FROM `settings` WHERE `settings`.`organization_id` = `customer_sales`.`organization_id`) WHERE `currency` IS NULL;--> statement-breakpoint
UPDATE `register_closures` SET `currency` = (SELECT `currency` FROM `settings` WHERE `settings`.`organization_id` = `register_closures`.`organization_id`) WHERE `currency` IS NULL;--> statement-breakpoint
UPDATE `rental_agreements` SET `currency` = (SELECT `currency` FROM `settings` WHERE `settings`.`organization_id` = `rental_agreements`.`organization_id`) WHERE `currency` IS NULL;--> statement-breakpoint
UPDATE `repair_orders` SET `currency` = (SELECT `currency` FROM `settings` WHERE `settings`.`organization_id` = `repair_orders`.`organization_id`) WHERE `currency` IS NULL;
