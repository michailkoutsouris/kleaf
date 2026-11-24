// Argument schemas for worker/src/routes/pageData.ts — read-only page
// aggregations. Most take no args; getProductsServicesPageData forwards
// query/type/sector/limit to catalog.listTemplates, and the procurement page
// takes an include flag.
import { noArgs, shortText, z } from "./common";

const productsServicesArgs = z
  .object({
    query: shortText.optional().nullable(),
    type: shortText.optional().nullable(),
    sector: shortText.optional().nullable(),
    // Forwarded to catalog.listTemplates, which clamps to 1..2000 itself (the
    // page default is 2000, above the common listLimit cap — bound loosely so
    // legit oversized values keep getting clamped instead of rejected).
    limit: z.number().finite().min(0).max(1_000_000).optional().nullable(),
    includeCatalog: z.boolean().optional(),
  })
  .passthrough();

export const pageDataSchemas: Record<string, z.ZodTypeAny> = {
  "pageData.getCorePageData": noArgs,
  "pageData.getDashboardPageData": noArgs,
  "pageData.getCustomerServicePageData": noArgs,
  "pageData.getPersonnelPageData": noArgs,
  "pageData.getReportsPageData": noArgs,
  "pageData.getRegisterClosurePageData": noArgs,
  "pageData.getProductsServicesPageData": productsServicesArgs,
  "pageData.getInventoryPageData": noArgs,
  "pageData.getProcurementPageData": z
    .object({ includeInventoryItems: z.boolean().optional() })
    .passthrough(),
  "pageData.getAppointmentsPageData": noArgs,
  "pageData.getVehiclesPageData": noArgs,
  "pageData.getAccommodationPageData": noArgs,
};
