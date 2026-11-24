import { activityHandlers } from "./activity";
import { recurringExpenseHandlers, recurringExpenseMutations } from "./recurringExpenses";
import { reminderHandlers } from "./reminders";
import { deletesHandlers } from "./deletes";
import { bookingHandlers, bookingMutations } from "./bookings";
import { businessProfileHandlers, businessProfileMutations } from "./businessProfile";
import { calendarHandlers, calendarMutations } from "./calendar";
import { catalogHandlers, catalogMutations } from "./catalog";
import { customerHandlers } from "./customers";
import { customerSaleHandlers, customerSaleMutations } from "./customerSales";
import { feedbackHandlers, feedbackMutations } from "./feedback";
import { inventoryHandlers, inventoryMutations } from "./inventory";
import { invoiceHandlers, invoiceMutations } from "./invoices";
import { mediaHandlers } from "./media";
import { profileHandlers, profileMutations } from "./profiles";
import { userEventHandlers } from "./userEvents";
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
import { billingHandlers, billingMutations } from "./billing";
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
import { rpcSchemas } from "../validation";
import type { LocalRpcHandler, RpcHandler } from "./types";

// Every RPC the Worker serves, keyed by `<module>.<function>` — the same names
// the client uses in getMutationReference() (src/lib/local-sync.ts) and
// convexQuery references. Phase 4 grows this map toward all 173 functions.
export const rpcHandlers: Record<string, RpcHandler> = {
  ...personnelHandlers,
  ...settingsHandlers,
  ...inventoryHandlers,
  ...purchaseOrderHandlers,
  ...catalogHandlers,
  ...productCatalogLinkHandlers,
  ...customerSaleHandlers,
  ...registerClosureHandlers,
  ...invoiceHandlers,
  ...vehicleHandlers,
  ...serviceAppointmentHandlers,
  ...repairOrderHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...feedbackHandlers,
  ...calendarHandlers,
  ...bookingHandlers,
  ...pageDataHandlers,
  ...mediaHandlers,
  ...profileHandlers,
  ...userEventHandlers,
  ...activityHandlers,
  ...deletesHandlers,
  ...recurringExpenseHandlers,
  ...reminderHandlers,
  ...locationHandlers,
  ...mydataHandlers,
  ...clientRegistryHandlers,
  ...receivablesHandlers,
  ...quoteHandlers,
  ...reportHandlers,
  ...scheduleHandlers,
  ...priceListHandlers,
  ...accountantHandlers,
  ...trackingHandlers,
  ...shareHandlers,
  ...shiftHandlers,
  ...crmHandlers,
  ...billingHandlers,
};

// Handlers ported to the encrypted business file (ADR-0002). Only the local
// service (src/local/service.ts) serves them; index.ts no longer does.
export const localRpcHandlers: Record<string, LocalRpcHandler> = {
  ...customerHandlers,
  ...businessProfileHandlers,
};

// shortcut: these local handlers still call Postgres-only helpers (the delete
// guard, R2 cleanup), so the local service refuses them until "Deletes and
// History undo work on SQLite" and "Attachments live in the business file".
export const AWAITING_LOCAL_PORT = new Set<string>([
  "customers.deleteCustomer",
  "customers.updateCustomerAvatar",
]);

const registeredHandlers: Record<string, unknown> = { ...rpcHandlers, ...localRpcHandlers };

/** True when `name` is a registered RPC, on Postgres or on the business file. */
export function isRegisteredRpc(name: string): boolean {
  return Object.hasOwn(registeredHandlers, name);
}

// Handlers that enforce their own authorization beyond the org session, or
// write only caller-owned rows — intentionally NOT editor-gated:
// - activity.reverse / reverseAnalyze: owner/admin-gated inside the handler.
// - profiles.updatePreferences: writes only the caller's own profile row.
// - media.generateAvatarUploadUrl: mints a short-lived upload token; the
//   storageId is only attached to entities via editor-gated mutations.
const SELF_GATED_NAMES = new Set<string>([
  "activity.reverse",
  "activity.reverseAnalyze",
  "profiles.updatePreferences",
  "media.generateAvatarUploadUrl",
]);

// Read-only handlers whose names don't start with a read verb.
const READ_EXCEPTIONS = new Set<string>(["entities.deleteAnalyze", "tracking.lookupSerial"]);

// Names that write data — these require an editor-or-above role
// (requireWriteSession). Everything else only needs a valid org session.
export const MUTATION_NAMES = new Set<string>([
  "customers.upsertCustomer",
  "customers.deleteCustomer",
  "customers.updateCustomerAvatar",
  "inventory.updateInventorySupplierAvatar",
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
  ...feedbackMutations,
  ...calendarMutations,
  ...bookingMutations,
  ...profileMutations,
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
  ...billingMutations,
]);

// ── Fail-closed registration check ──────────────────────────────────────────
// Every handler must be classified: an editor-gated mutation, a read
// (list*/get* or an explicit read exception), or explicitly self-gated. A
// write handler that is merely *registered* would otherwise run with only a
// viewer-level org session — this throws at module init (deploy fails fast)
// instead of shipping that fail-open.
const READ_NAME = /^[a-zA-Z]+\.(list|get)[A-Z]?/;
for (const name of Object.keys(registeredHandlers)) {
  if (MUTATION_NAMES.has(name)) continue;
  if (SELF_GATED_NAMES.has(name)) continue;
  if (READ_EXCEPTIONS.has(name)) continue;
  if (READ_NAME.test(name)) continue;
  throw new Error(
    `RPC handler "${name}" is not classified as read, mutation, or self-gated — refusing to register a fail-open handler`,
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
