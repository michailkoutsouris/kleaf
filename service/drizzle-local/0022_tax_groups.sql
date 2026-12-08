ALTER TABLE `customer_sale_items` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `customer_sale_items` ADD `net_amount` real;--> statement-breakpoint
ALTER TABLE `customer_sale_items` ADD `tax_amount` real;--> statement-breakpoint
ALTER TABLE `customer_sale_items` ADD `taxes` text;--> statement-breakpoint
ALTER TABLE `customers` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `products_services` ADD `tax_group_id` text;