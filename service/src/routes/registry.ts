import { activityHandlers } from "./activity";
import { agentGrantHandlers } from "./agentGrants";
import { recurringExpenseHandlers } from "./recurringExpenses";
import { recurringSaleHandlers } from "./recurringSales";
import { reminderHandlers } from "./reminders";
import { notificationHandlers } from "./notifications";
import { deletesHandlers } from "./deletes";
import { bookingHandlers } from "./bookings";
import { businessProfileHandlers } from "./businessProfile";
import { calendarHandlers } from "./calendar";
import { catalogHandlers } from "./catalog";
import { customerHandlers } from "./customers";
import { customerSaleHandlers } from "./customerSales";
import { profitHandlers } from "./profit";
import { saleReturnHandlers } from "./saleReturns";
import { fileHandlers } from "./files";
import { inventoryHandlers } from "./inventory";
import { invoiceHandlers } from "./invoices";
import { registerClosureHandlers } from "./registerClosures";
import { serviceAppointmentHandlers } from "./serviceAppointments";
import { vehicleHandlers } from "./vehicles";
import { personnelHandlers } from "./personnel";
import { productCatalogLinkHandlers } from "./productCatalogLinks";
import { pageDataHandlers } from "./pageData";
import { purchaseOrderHandlers } from "./purchaseOrders";
import { locationHandlers } from "./locations";
import { checkInLogHandlers } from "./checkInLog";
import { fiscalDocumentHandlers } from "./fiscalDocuments";
import { receivablesHandlers } from "./receivables";
import { quoteHandlers } from "./quotes";
import { reportHandlers } from "./reports";
import { priceListHandlers } from "./priceLists";
import { accountantHandlers } from "./accountant";
import { trackingHandlers } from "./tracking";
import { shiftHandlers } from "./shifts";
import { staffAvailabilityHandlers } from "./staffAvailability";
import { crmHandlers } from "./crm";
import { rentalAgreementHandlers } from "./rentalAgreements";
import { repairOrderHandlers } from "./repairOrders";
import { jobHoursHandlers } from "./jobHours";
import { vehicleSalesListingHandlers } from "./vehicleSalesListings";
import { settingsHandlers } from "./settings";
import { supplierHandlers } from "./suppliers";
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import type { LocalRpcHandler } from "./types";

// Every RPC's handler, keyed by its catalogue name (src/shared/rpc-catalogue.ts):
// a name without a handler, or a handler without a name, does not compile. Only
// the local service (src/local/service.ts) serves them, on the encrypted
// business file (ADR-0002); src/shared/rpc-schemas holds each one's argument schema.
export const localRpcHandlers = {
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
  ...staffAvailabilityHandlers,
  ...calendarHandlers,
  ...crmHandlers,
  ...priceListHandlers,
  ...serviceAppointmentHandlers,
  ...agentGrantHandlers,
  ...trackingHandlers,
  ...customerSaleHandlers,
  ...saleReturnHandlers,
  ...receivablesHandlers,
  ...recurringExpenseHandlers,
  ...recurringSaleHandlers,
  ...quoteHandlers,
  ...invoiceHandlers,
  ...fiscalDocumentHandlers,
  ...registerClosureHandlers,
  ...vehicleHandlers,
  ...repairOrderHandlers,
  ...jobHoursHandlers,
  ...vehicleSalesListingHandlers,
  ...rentalAgreementHandlers,
  ...checkInLogHandlers,
  ...bookingHandlers,
  ...pageDataHandlers,
  ...reminderHandlers,
  ...notificationHandlers,
  ...accountantHandlers,
  ...reportHandlers,
  ...profitHandlers,
} satisfies Record<RpcName, LocalRpcHandler>;

/** What the RPC `name` answers: its handler's result, as the window reads it. */
export type RpcResult<Name extends RpcName> = Awaited<ReturnType<(typeof localRpcHandlers)[Name]>>;
