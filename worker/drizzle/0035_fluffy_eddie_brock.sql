DROP INDEX "mutation_receipts_org_cmid";--> statement-breakpoint
DROP INDEX "user_mutation_receipts_user_cmid";--> statement-breakpoint
CREATE INDEX "mutation_receipts_org_cmid" ON "mutation_receipts" USING btree ("organization_id","client_mutation_id");--> statement-breakpoint
CREATE INDEX "user_mutation_receipts_user_cmid" ON "user_mutation_receipts" USING btree ("user_id","client_mutation_id");