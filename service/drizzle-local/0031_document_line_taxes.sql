ALTER TABLE `purchase_order_items` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `purchase_order_items` ADD `net_amount` real;--> statement-breakpoint
ALTER TABLE `purchase_order_items` ADD `tax_amount` real;--> statement-breakpoint
ALTER TABLE `purchase_order_items` ADD `taxes` text;--> statement-breakpoint
ALTER TABLE `quote_items` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `quote_items` ADD `net_amount` real;--> statement-breakpoint
ALTER TABLE `quote_items` ADD `tax_amount` real;--> statement-breakpoint
ALTER TABLE `quote_items` ADD `taxes` text;--> statement-breakpoint
ALTER TABLE `rental_agreements` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `rental_agreements` ADD `net_amount` real;--> statement-breakpoint
ALTER TABLE `rental_agreements` ADD `tax_amount` real;--> statement-breakpoint
ALTER TABLE `rental_agreements` ADD `taxes` text;--> statement-breakpoint
ALTER TABLE `repair_order_items` ADD `tax_group_id` text;--> statement-breakpoint
ALTER TABLE `repair_order_items` ADD `net_amount` real;--> statement-breakpoint
ALTER TABLE `repair_order_items` ADD `tax_amount` real;--> statement-breakpoint
ALTER TABLE `repair_order_items` ADD `taxes` text;--> statement-breakpoint
ALTER TABLE `vehicle_sales_listings` ADD `tax_group_id` text;