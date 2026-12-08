import { activityHandlers } from "./activity";
import { agentGrantHandlers, agentGrantMutations } from "./agentGrants";
import { recurringExpenseHandlers, recurringExpenseMutations } from "./recurringExpenses";
import { reminderHandlers } from "./reminders";
import { notificationHandlers, notificationMutations } from "./notifications";
import { deletesHandlers } from "./deletes";
import { bookingHandlers, bookingMutations } from "./bookings";
import { businessProfileHandlers, businessProfileMutations } from "./businessProfile";
import { calendarHandlers, calendarMutations } from "./calendar";
import { catalogHandlers, catalogMutations } from "./catalog";
import { customerHandlers, customerMutations } from "./customers";
import { customerSaleHandlers, customerSaleMutations } from "./customerSales";
import { fileHandlers } from "./files";
import { inventoryHandlers, inventoryMutations } from "./inventory";
import { invoiceHandlers, invoiceMutations } from "./invoices";
import {
  registerClosureHandlers,
  registerClosureMutations,
} from "./registerClosures";
import {
  serviceAppointmentHandlers,
  serviceAppointmentMutations,
} from "./serviceAppointments";
import { vehicleHandlers, vehicleMutations } from "./vehicles";
import { personnelHandlers, personnelMutations } from "./personnel";
import {
  productCatalogLinkHandlers,
  productCatalogLinkMutations,
} from "./productCatalogLinks";
import { dashboardHandlers } from "./dashboard";
import { purchaseOrderHandlers, purchaseOrderMutations } from "./purchaseOrders";
import { locationHandlers, locationMutations } from "./locations";
import { checkInLogHandlers, checkInLogMutations } from "./checkInLog";
import { fiscalDocumentHandlers, fiscalDocumentMutations } from "./fiscalDocuments";
import { receivablesHandlers } from "./receivables";
import { quoteHandlers, quoteMutations } from "./quotes";
import { reportHandlers, reportMutations } from "./reports";
import { priceListHandlers, priceListMutations } from "./priceLists";
import { accountantHandlers } from "./accountant";
import { trackingHandlers, trackingMutations } from "./tracking";
import { shiftHandlers, shiftMutations } from "./shifts";
import { crmHandlers, crmMutations } from "./crm";
import {
  rentalAgreementHandlers,
  rentalAgreementMutations,
} from "./rentalAgreements";
import { repairOrderHandlers, repairOrderMutations } from "./repairOrders";
import {
  vehicleSalesListingHandlers,
  vehicleSalesListingMutations,
} from "./vehicleSalesListings";
import { settingsHandlers, settingsMutations } from "./settings";
import { supplierHandlers, supplierMutations } from "./suppliers";
import { rpcSchemas } from "../validation";
import type { LocalRpcHandler } from "./types";

// Every RPC, keyed by `<module>.<function>`: the names the client's
// `api.<module>.<fn>` proxy yields. Only the local service (src/local/service.ts)
// serves them, on the encrypted business file (ADR-0002).
export const localRpcHandlers: Record<string, LocalRpcHandler> = {
  ...customerHandlers,
  ...deletesHandlers,
  ...activityHandlers,
  ...businessProfileHandlers,
  ...fileHandlers,
  ...supplierHandlers,
  ...locationHandlers,
  ...settingsHandlers,
  ...catalogHandlers,
  ...productCatalogLinkHandlers,
  ...inventoryHandlers,
  ...purchaseOrderHandlers,
  ...personnelHandlers,
  ...shiftHandlers,
  ...calendarHandlers,
  ...crmHandlers,
  ...priceListHandlers,
  ...serviceAppointmentHandlers,
  ...agentGrantHandlers,
  ...trackingHandlers,
  ...customerSaleHandlers,
  ...receivablesHandlers,
  ...recurringExpenseHandlers,
  ...quoteHandlers,
  ...invoiceHandlers,
  ...fiscalDocumentHandlers,
  ...registerClosureHandlers,
  ...vehicleHandlers,
  ...repairOrderHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...checkInLogHandlers,
  ...bookingHandlers,
  ...dashboardHandlers,
  ...reminderHandlers,
  ...notificationHandlers,
  ...accountantHandlers,
  ...reportHandlers,
};

const registeredHandlers: Record<string, unknown> = localRpcHandlers;

/** True when `name` is a registered RPC. */
export function isRegisteredRpc(name: string): boolean {
  return Object.hasOwn(registeredHandlers, name);
}

// Read-only handlers whose names don't start with a read verb.
const READ_EXCEPTIONS = new Set<string>([
  "activity.reverseAnalyze",
  "catalog.searchCatalog",
  "entities.deleteAnalyze",
  "notifications.unreadCount",
  "tracking.lookupSerial",
]);

// Names that write data: they need a clientMutationId and get the write pool.
export const MUTATION_NAMES = new Set<string>([
  ...customerMutations,
  "activity.reverse",
  ...supplierMutations,
  ...businessProfileMutations,
  ...personnelMutations,
  ...settingsMutations,
  ...inventoryMutations,
  ...purchaseOrderMutations,
  ...catalogMutations,
  ...productCatalogLinkMutations,
  ...customerSaleMutations,
  ...registerClosureMutations,
  ...invoiceMutations,
  ...vehicleMutations,
  ...serviceAppointmentMutations,
  ...repairOrderMutations,
  ...vehicleSalesListingMutations,
  ...rentalAgreementMutations,
  ...calendarMutations,
  ...bookingMutations,
  ...recurringExpenseMutations,
  ...locationMutations,
  ...fiscalDocumentMutations,
  ...checkInLogMutations,
  ...quoteMutations,
  ...reportMutations,
  ...priceListMutations,
  ...trackingMutations,
  ...shiftMutations,
  ...crmMutations,
  ...agentGrantMutations,
  ...notificationMutations,
]);

// ── Fail-closed registration check ──────────────────────────────────────────
// Every handler must be classified: a mutation or a read (list*/get* or an
// explicit read exception). A write handler that is merely *registered* would
// otherwise run on the read-only connection without an idempotency receipt —
// this throws at module init instead.
const READ_NAME = /^[a-zA-Z]+\.(list|get)[A-Z]?/;
for (const name of Object.keys(registeredHandlers)) {
  if (MUTATION_NAMES.has(name)) continue;
  if (READ_EXCEPTIONS.has(name)) continue;
  if (READ_NAME.test(name)) continue;
  throw new Error(
    `RPC handler "${name}" is not classified as read or mutation — refusing to register a fail-open handler`,
  );
}
for (const name of MUTATION_NAMES) {
  if (!isRegisteredRpc(name)) {
    throw new Error(`MUTATION_NAMES entry "${name}" has no registered handler`);
  }
}
// Every handler must also have an argument schema — unvalidated input at the
// trust boundary is the same class of fail-open as an ungated write.
for (const name of Object.keys(registeredHandlers)) {
  if (!rpcSchemas[name]) {
    throw new Error(
      `RPC handler "${name}" has no argument schema in src/validation — refusing to serve unvalidated input`,
    );
  }
}
