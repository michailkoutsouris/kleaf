// Argument schemas for the read-only page
// aggregations. Most take no args; getProductsServicesPageData forwards
// query/type/sector/limit to catalog.listTemplates, and the procurement page
// takes an include flag.
import { noArgs, shortText, z } from "./common";
import type { RpcTable } from "../routes/types";

const productsServicesArgs = z
  .object({
    query: shortText.optional().nullable(),
    type: shortText.optional().nullable(),
    sector: shortText.optional().nullable(),
    // Forwarded to catalog.listTemplates, which clamps it to 1..2000.
    limit: z.number().int().min(1).max(2000).optional().nullable(),
    includeCatalog: z.boolean().optional(),
  })
  .passthrough();

export const pageDataSchemas = {
  "pageData.getExpensesPageData": noArgs,
  "pageData.getDashboardPageData": noArgs,
  "pageData.getReportsPageData": noArgs,
  "pageData.getRegisterClosurePageData": noArgs,
  "pageData.getProductsServicesPageData": productsServicesArgs,
  "pageData.getProcurementPageData": z
    .object({ includeInventoryItems: z.boolean().optional() })
    .passthrough(),
  "pageData.getAppointmentsPageData": noArgs,
  "pageData.getVehiclesPageData": noArgs,
  "pageData.getAccommodationPageData": noArgs,
} satisfies RpcTable<z.ZodTypeAny>;
