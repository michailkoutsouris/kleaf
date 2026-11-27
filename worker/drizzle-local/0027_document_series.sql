ALTER TABLE `quotes` ADD `series` text;--> statement-breakpoint
ALTER TABLE `quotes` ADD `sequence_number` integer;--> statement-breakpoint
ALTER TABLE `quotes` ADD `document_number` text;--> statement-breakpoint
CREATE UNIQUE INDEX `quotes_series_number` ON `quotes` (`organization_id`,`series`,`sequence_number`) WHERE series is not null;