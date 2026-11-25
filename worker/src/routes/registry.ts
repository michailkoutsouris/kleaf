import { activityHandlers } from "./activity";
import { agentGrantHandlers, agentGrantMutations } from "./agentGrants";
import { recurringExpenseHandlers, recurringExpenseMutations } from "./recurringExpenses";
import { reminderHandlers } from "./reminders";
import { deletesHandlers } from "./deletes";
import { bookingHandlers, bookingMutations } from "./bookings";
import { businessProfileHandlers, businessProfileMutations } from "./businessProfile";
import { calendarHandlers, calendarMutations } from "./calendar";
import { catalogHandlers, catalogMutations } from "./catalog";
import { customerHandlers } from "./customers";
import { customerSaleHandlers, customerSaleMutations } from "./customerSales";
import { fileHandlers } from "./files";
import { inventoryHandlers, inventoryMutations } from "./inventory";
import { stockCountHandlers, stockCountMutations } from "./stockCountsPostgres";
import { invoiceHandlers, invoiceMutations } from "./invoices";
import {
  registerClosureHandlers,
  registerClosureMutations,
} from "./registerClosures";
import {
  serviceAppointmentHandlers,
  serviceAppointmentMutations,
} from "./serviceAppointments";
import {
  serviceAppointmentPostgresHandlers,
  serviceAppointmentPostgresMutations,
} from "./serviceAppointmentsPostgres";
import { vehicleHandlers, vehicleMutations } from "./vehicles";
import { personnelHandlers, personnelMutations } from "./personnel";
import {
  productCatalogLinkHandlers,
  productCatalogLinkMutations,
} from "./productCatalogLinks";
import { pageDataHandlers } from "./pageData";
import { purchaseOrderHandlers, purchaseOrderMutations } from "./purchaseOrders";
import { locationHandlers, locationMutations } from "./locations";
import { clientRegistryHandlers, clientRegistryMutations } from "./clientRegistry";
import { mydataHandlers, mydataMutations } from "./mydata";
import { receivablesHandlers, receivablesMutations } from "./receivables";
import { quoteHandlers, quoteMutations } from "./quotes";
import { reportHandlers, reportMutations } from "./reports";
import { scheduleHandlers, scheduleMutations } from "./schedules";
import { priceListHandlers, priceListMutations } from "./priceLists";
import { accountantHandlers, accountantMutations } from "./accountant";
import { trackingHandlers, trackingMutations } from "./tracking";
import { shareHandlers, shareMutations } from "./share";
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
import type { LocalRpcHandler, RpcHandler } from "./types";

// Every RPC the Worker serves, keyed by `<module>.<function>` — the same names
// the client uses in getMutationReference() (src/lib/local-sync.ts) and
// convexQuery references. Phase 4 grows this map toward all 173 functions.
export const rpcHandlers: Record<string, RpcHandler> = {
  ...stockCountHandlers,
  ...customerSaleHandlers,
  ...registerClosureHandlers,
  ...invoiceHandlers,
  ...vehicleHandlers,
  ...serviceAppointmentPostgresHandlers,
  ...repairOrderHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...bookingHandlers,
  ...pageDataHandlers,
  ...recurringExpenseHandlers,
  ...reminderHandlers,
  ...mydataHandlers,
  ...clientRegistryHandlers,
  ...receivablesHandlers,
  ...quoteHandlers,
  ...reportHandlers,
  ...scheduleHandlers,
  ...accountantHandlers,
  ...trackingHandlers,
  ...shareHandlers,
};

// Handlers ported to the encrypted business file (ADR-0002). Only the local
// service (src/local/service.ts) serves them; index.ts no longer does.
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
};

const registeredHandlers: Record<string, unknown> = { ...rpcHandlers, ...localRpcHandlers };

/** True when `name` is a registered RPC, on Postgres or on the business file. */
export function isRegisteredRpc(name: string): boolean {
  return Object.hasOwn(registeredHandlers, name);
}

// Read-only handlers whose names don't start with a read verb.
const READ_EXCEPTIONS = new Set<string>([
  "activity.reverseAnalyze",
  "catalog.searchCatalog",
  "entities.deleteAnalyze",
  "tracking.lookupSerial",
]);

// Names that write data: they need a clientMutationId and get the write pool.
export const MUTATION_NAMES = new Set<string>([
  "customers.upsertCustomer",
  "customers.deleteCustomer",
  "customers.updateCustomerAvatar",
  "customers.importCustomers",
  "activity.reverse",
  ...supplierMutations,
  ...businessProfileMutations,
  ...personnelMutations,
  ...settingsMutations,
  ...inventoryMutations,
  ...stockCountMutations,
  ...purchaseOrderMutations,
  ...catalogMutations,
  ...productCatalogLinkMutations,
  ...customerSaleMutations,
  ...registerClosureMutations,
  ...invoiceMutations,
  ...vehicleMutations,
  ...serviceAppointmentMutations,
  ...serviceAppointmentPostgresMutations,
  ...repairOrderMutations,
  ...vehicleSalesListingMutations,
  ...rentalAgreementMutations,
  ...calendarMutations,
  ...bookingMutations,
  ...recurringExpenseMutations,
  ...locationMutations,
  ...mydataMutations,
  ...clientRegistryMutations,
  ...receivablesMutations,
  ...quoteMutations,
  ...reportMutations,
  ...scheduleMutations,
  ...priceListMutations,
  ...accountantMutations,
  ...trackingMutations,
  ...shareMutations,
  ...shiftMutations,
  ...crmMutations,
  ...agentGrantMutations,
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
