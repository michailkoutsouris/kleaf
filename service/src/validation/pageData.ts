// Argument schemas for the read-only page aggregations. Most take no args;
// the Appointments and Vehicles pages take the first weekday of their
// 'This week' tile (weekStartsOn); getProductsServicesPageData forwards its
// template search to catalog.listTemplates, the procurement page takes an
// include flag, and the palette's record search its query.
import { DEFAULT_WEEK_STARTS_ON } from "../../../src/shared/schedule";
import { noArgs, z } from "./common";
import { templateSearch } from "./catalog";
import type { RpcTable } from "../routes/types";

// The 'This week' tiles count the calendar week from the window's first weekday (0 Sunday … 6 Saturday).
const weekArgs = z
  .object({ weekStartsOn: z.number().int().min(0).max(6).default(DEFAULT_WEEK_STARTS_ON) })
  .passthrough();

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
  "pageData.getAppointmentsPageData": weekArgs,
  "pageData.getVehiclesPageData": weekArgs,
  "pageData.getPersonnelPageData": noArgs,
  "pageData.getAccommodationPageData": noArgs,
  "pageData.searchRecords": z.object({ query: z.string().trim().min(2).max(200) }),
} satisfies RpcTable<z.ZodTypeAny>;
