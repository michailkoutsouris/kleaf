ALTER TABLE `products_services` ADD `inventory_item_id` text;--> statement-breakpoint
CREATE INDEX `ps_inventory_item` ON `products_services` (`inventory_item_id`);