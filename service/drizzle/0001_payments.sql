CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`public_id` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`deleted_at` integer,
	`customer_sale_id` text,
	`purchase_order_id` text,
	`paid_on` text NOT NULL,
	`amount` real NOT NULL,
	`payment_method` text,
	`reference` text,
	`notes` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `payments_public` ON `payments` (`public_id`);--> statement-breakpoint
CREATE INDEX `payments_sale` ON `payments` (`customer_sale_id`);--> statement-breakpoint
CREATE INDEX `payments_order` ON `payments` (`purchase_order_id`);--> statement-breakpoint
CREATE INDEX `payments_day` ON `payments` (`paid_on`);--> statement-breakpoint
-- What earlier versions kept as one sum becomes a payment, dated on the sale or bill: they stored no other date.
-- A deleted record's payment is deleted with it, at the same moment, so undoing the delete brings both back.
INSERT INTO `payments` (`id`, `created_at`, `updated_at`, `public_id`, `deleted_at`, `customer_sale_id`, `paid_on`, `amount`, `payment_method`)
SELECT lower(hex(randomblob(16))), `created_at`, `updated_at`, printf('PAY-S%07d', rowid), `deleted_at`, `public_id`,
	coalesce(nullif(`sale_date`, ''), business_date(`created_at`, coalesce((SELECT json_extract(`data`, '$.timeZone') FROM `settings` LIMIT 1), 'UTC'))),
	CASE `payment_status` WHEN 'partial' THEN min(`paid_amount`, `amount`) ELSE `amount` END, `payment_method`
FROM `customer_sales`
WHERE `amount` > 0 AND (`payment_status` = 'paid' OR (`payment_status` = 'partial' AND `paid_amount` > 0));--> statement-breakpoint
INSERT INTO `payments` (`id`, `created_at`, `updated_at`, `public_id`, `deleted_at`, `purchase_order_id`, `paid_on`, `amount`, `payment_method`, `reference`)
SELECT lower(hex(randomblob(16))), `created_at`, `updated_at`, printf('PAY-P%07d', rowid), `deleted_at`, `public_id`,
	coalesce(nullif(`order_date`, ''), business_date(`created_at`, coalesce((SELECT json_extract(`data`, '$.timeZone') FROM `settings` LIMIT 1), 'UTC'))),
	CASE `payment_status` WHEN 'partial' THEN min(`paid_amount`, `total_amount`) ELSE `total_amount` END, `payment_method`, `payment_reference`
FROM `purchase_orders`
WHERE `total_amount` > 0 AND (`payment_status` = 'paid' OR (`payment_status` = 'partial' AND `paid_amount` > 0));--> statement-breakpoint
UPDATE `customer_sales` SET
	`payment_status` = CASE WHEN `payment_status` <> 'partial' THEN `payment_status` WHEN coalesce(`paid_amount`, 0) <= 0 THEN 'unpaid' WHEN `paid_amount` >= `amount` THEN 'paid' ELSE 'partial' END,
	`paid_amount` = CASE `payment_status` WHEN 'paid' THEN coalesce(`amount`, 0) WHEN 'partial' THEN max(0, min(coalesce(`paid_amount`, 0), coalesce(`amount`, 0))) ELSE 0 END;--> statement-breakpoint
UPDATE `purchase_orders` SET
	`payment_status` = CASE WHEN `payment_status` <> 'partial' THEN `payment_status` WHEN coalesce(`paid_amount`, 0) <= 0 THEN 'unpaid' WHEN `paid_amount` >= `total_amount` THEN 'paid' ELSE 'partial' END,
	`paid_amount` = CASE `payment_status` WHEN 'paid' THEN coalesce(`total_amount`, 0) WHEN 'partial' THEN max(0, min(coalesce(`paid_amount`, 0), coalesce(`total_amount`, 0))) ELSE 0 END;
