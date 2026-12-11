// Argument schemas for the read-only page
// aggregations. Most take no args; getProductsServicesPageData forwards its
// template search to catalog.listTemplates, and the procurement page takes an
// include flag.
import { noArgs, z } from "./common";
import { templateSearch } from "./catalog";
import type { RpcTable } from "../routes/types";

const productsServicesArgs = z
  .object({ ...templateSearch, includeCatalog: z.boolean().optional() })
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
  "pageData.getPersonnelPageData": noArgs,
  "pageData.getAccommodationPageData": noArgs,
} satisfies RpcTable<z.ZodTypeAny>;
