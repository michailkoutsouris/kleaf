// Aggregated RPC argument schemas, keyed by the same `<module>.<function>`
// names as routes/registry.ts. The dispatcher in index.ts parses args against
// these before any handler runs; registry.ts asserts at init that every
// registered handler has a schema (fail-closed, like the auth classification).
import type { z } from "zod";
import { activitySchemas } from "./activity";
import { bookingsSchemas } from "./bookings";
import { businessProfileSchemas } from "./businessProfile";
import { calendarSchemas } from "./calendar";
import { catalogSchemas } from "./catalog";
import { customerSalesSchemas } from "./customerSales";
import { customersSchemas } from "./customers";
import { recurringExpensesSchemas } from "./recurringExpenses";
import { remindersSchemas } from "./reminders";
import { deletesSchemas } from "./deletes";
import { feedbackSchemas } from "./feedback";
import { inventorySchemas } from "./inventory";
import { invoicesSchemas } from "./invoices";
import { mediaSchemas } from "./media";
import { pageDataSchemas } from "./pageData";
import { personnelSchemas } from "./personnel";
import { productCatalogLinksSchemas } from "./productCatalogLinks";
import { profilesSchemas } from "./profiles";
import { purchaseOrdersSchemas } from "./purchaseOrders";
import { registerClosuresSchemas } from "./registerClosures";
import { locationsSchemas } from "./locations";
import { clientRegistrySchemas } from "./clientRegistry";
import { mydataSchemas } from "./mydata";
import { receivablesSchemas } from "./receivables";
import { quotesSchemas } from "./quotes";
import { reportsSchemas } from "./reports";
import { schedulesSchemas } from "./schedules";
import { priceListsSchemas } from "./priceLists";
import { accountantSchemas } from "./accountant";
import { trackingSchemas } from "./tracking";
import { shareSchemas } from "./share";
import { shiftsSchemas } from "./shifts";
import { crmSchemas } from "./crm";
import { billingSchemas } from "./billing";
import { rentalAgreementsSchemas } from "./rentalAgreements";
import { repairOrdersSchemas } from "./repairOrders";
import { serviceAppointmentsSchemas } from "./serviceAppointments";
import { settingsSchemas } from "./settings";
import { userEventsSchemas } from "./userEvents";
import { vehicleSalesListingsSchemas } from "./vehicleSalesListings";
import { vehiclesSchemas } from "./vehicles";

export const rpcSchemas: Record<string, z.ZodTypeAny> = {
  ...activitySchemas,
  ...bookingsSchemas,
  ...businessProfileSchemas,
  ...calendarSchemas,
  ...catalogSchemas,
  ...customerSalesSchemas,
  ...customersSchemas,
  ...recurringExpensesSchemas,
  ...remindersSchemas,
  ...deletesSchemas,
  ...feedbackSchemas,
  ...inventorySchemas,
  ...invoicesSchemas,
  ...mediaSchemas,
  ...pageDataSchemas,
  ...personnelSchemas,
  ...productCatalogLinksSchemas,
  ...profilesSchemas,
  ...purchaseOrdersSchemas,
  ...registerClosuresSchemas,
  ...locationsSchemas,
  ...mydataSchemas,
  ...clientRegistrySchemas,
  ...receivablesSchemas,
  ...quotesSchemas,
  ...reportsSchemas,
  ...schedulesSchemas,
  ...priceListsSchemas,
  ...accountantSchemas,
  ...trackingSchemas,
  ...shareSchemas,
  ...shiftsSchemas,
  ...crmSchemas,
  ...billingSchemas,
  ...rentalAgreementsSchemas,
  ...repairOrdersSchemas,
  ...serviceAppointmentsSchemas,
  ...settingsSchemas,
  ...userEventsSchemas,
  ...vehicleSalesListingsSchemas,
  ...vehiclesSchemas,
};

/** Compact, user-safe summary of the first few validation issues. */
export function formatArgsError(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "args"}: ${i.message}`)
    .join("; ");
}
