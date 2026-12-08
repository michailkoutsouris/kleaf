ALTER TABLE `purchase_orders` ADD `kind` text DEFAULT 'order' NOT NULL;--> statement-breakpoint
-- An order saved without lines was an expense (the Expenses tab and the reports read it so).
UPDATE `purchase_orders` SET `kind` = 'expense' WHERE NOT EXISTS (
  SELECT 1 FROM `purchase_order_items` WHERE `purchase_order_items`.`purchase_order_id` = `purchase_orders`.`public_id`
);
