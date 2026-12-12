// Argument schemas for the read-only page aggregations. Most take no args;
// the Appointments and Vehicles pages take the first weekday of their
// 'This week' tile (weekStartsOn), the procurement page takes an include
// flag, a vehicle's page its id, and the palette's record search its query.
import { SEARCH_QUERY_LIMITS } from "../field-limits";
import { DEFAULT_WEEK_STARTS_ON } from "../schedule";
import { idArg, noArgs, z } from "./common";
import type { RpcTable } from "../rpc-catalogue";

// The 'This week' tiles count the calendar week from the window's first weekday (0 Sunday … 6 Saturday).
const weekArgs = z
  .object({ weekStartsOn: z.number().int().min(0).max(6).default(DEFAULT_WEEK_STARTS_ON) })
  .passthrough();

export const pageDataSchemas = {
  "pageData.getExpensesPageData": noArgs,
  "pageData.getDashboardPageData": noArgs,
  "pageData.getReportsPageData": noArgs,
  "pageData.getRegisterClosurePageData": noArgs,
  "pageData.getProcurementPageData": noArgs,
  "pageData.getAppointmentsPageData": weekArgs,
  "pageData.getVehiclesPageData": weekArgs,
  "pageData.getVehicleDetailPageData": z.object({ id: idArg }).passthrough(),
  "pageData.getPersonnelPageData": noArgs,
  "pageData.getAccommodationPageData": noArgs,
  "pageData.searchRecords": z.object({ query: z.string().trim().min(SEARCH_QUERY_LIMITS.min).max(SEARCH_QUERY_LIMITS.max) }),
} satisfies RpcTable<z.ZodTypeAny>;
