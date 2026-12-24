// Every RPC's argument schema, keyed by its catalogue name like
// routes/registry.ts: a name without a schema does not compile, so no handler
// runs on unvalidated input. The service parses args against these first.
import type { FieldProblem } from "../errors";
import type { z } from "zod";
import type { RpcName } from "../rpc-catalogue";
import { activitySchemas } from "./activity";
import { agentGrantsSchemas } from "./agentGrants";
import { bookingsSchemas } from "./bookings";
import { businessProfileSchemas } from "./businessProfile";
import { calendarSchemas } from "./calendar";
import { catalogSchemas } from "./catalog";
import { customerSalesSchemas } from "./customerSales";
import { customersSchemas } from "./customers";
import { recurringExpensesSchemas } from "./recurringExpenses";
import { recurringSalesSchemas } from "./recurringSales";
import { notificationsSchemas } from "./notifications";
import { remindersSchemas } from "./reminders";
import { deletesSchemas } from "./deletes";
import { inventorySchemas } from "./inventory";
import { suppliersSchemas } from "./suppliers";
import { invoicesSchemas } from "./invoices";
import { filesSchemas } from "./files";
import { pageDataSchemas } from "./pageData";
import { personnelSchemas } from "./personnel";
import { productCatalogLinksSchemas } from "./productCatalogLinks";
import { purchaseOrdersSchemas } from "./purchaseOrders";
import { registerClosuresSchemas } from "./registerClosures";
import { locationsSchemas } from "./locations";
import { checkInLogSchemas } from "./checkInLog";
import { fiscalDocumentsSchemas } from "./fiscalDocuments";
import { receivablesSchemas } from "./receivables";
import { quotesSchemas } from "./quotes";
import { reportsSchemas } from "./reports";
import { priceListsSchemas } from "./priceLists";
import { accountantSchemas } from "./accountant";
import { trackingSchemas } from "./tracking";
import { shiftsSchemas } from "./shifts";
import { staffAvailabilitySchemas } from "./staffAvailability";
import { crmSchemas } from "./crm";
import { rentalAgreementsSchemas } from "./rentalAgreements";
import { repairOrdersSchemas } from "./repairOrders";
import { serviceAppointmentsSchemas } from "./serviceAppointments";
import { settingsSchemas } from "./settings";
import { vehicleSalesListingsSchemas } from "./vehicleSalesListings";
import { vehiclesSchemas } from "./vehicles";

export const rpcSchemas = {
  ...activitySchemas,
  ...agentGrantsSchemas,
  ...bookingsSchemas,
  ...businessProfileSchemas,
  ...calendarSchemas,
  ...catalogSchemas,
  ...customerSalesSchemas,
  ...customersSchemas,
  ...recurringExpensesSchemas,
  ...recurringSalesSchemas,
  ...remindersSchemas,
  ...notificationsSchemas,
  ...deletesSchemas,
  ...inventorySchemas,
  ...suppliersSchemas,
  ...invoicesSchemas,
  ...filesSchemas,
  ...pageDataSchemas,
  ...personnelSchemas,
  ...productCatalogLinksSchemas,
  ...purchaseOrdersSchemas,
  ...registerClosuresSchemas,
  ...locationsSchemas,
  ...fiscalDocumentsSchemas,
  ...checkInLogSchemas,
  ...receivablesSchemas,
  ...quotesSchemas,
  ...reportsSchemas,
  ...priceListsSchemas,
  ...accountantSchemas,
  ...trackingSchemas,
  ...shiftsSchemas,
  ...staffAvailabilitySchemas,
  ...crmSchemas,
  ...rentalAgreementsSchemas,
  ...repairOrdersSchemas,
  ...serviceAppointmentsSchemas,
  ...settingsSchemas,
  ...vehicleSalesListingsSchemas,
  ...vehiclesSchemas,
} satisfies Record<RpcName, z.ZodTypeAny>;

/** What a caller sends to the RPC `name`: its schema's input. */
export type RpcArgsOf<Name extends RpcName> = z.input<(typeof rpcSchemas)[Name]>;
/** What the RPC `name`'s handler receives: its schema's parsed output. */
export type RpcParsedArgs<Name extends RpcName> = z.infer<(typeof rpcSchemas)[Name]>;

const withArticle = (type: string) => (type === "null" || type === "nan" ? type : `${/^[aeiou]/.test(type) ? "an" : "a"} ${type}`);

/** Every argument a call got wrong, by its path: what an agent fixes (VALIDATION_ERROR's details). */
export function argsProblems(error: z.ZodError): FieldProblem[] {
  return error.issues.map((issue) => ({
    field: issue.path.reduce<string>((path, key) => (typeof key === "number" ? `${path}[${key}]` : path ? `${path}.${key}` : key), "") || "arguments",
    problem:
      issue.code === "invalid_type"
        ? issue.received === "undefined"
          ? "is required, and is missing"
          : `must be ${withArticle(issue.expected)}, not ${withArticle(issue.received)}`
        : issue.code === "invalid_enum_value"
          ? `cannot be ${JSON.stringify(issue.received)}`
          : issue.message,
    ...(issue.code === "invalid_enum_value" ? { allowed: issue.options } : {}),
  }));
}

/** Compact, user-safe summary of the first few validation issues. */
export function formatArgsError(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".") || "args"}: ${i.message}`)
    .join("; ");
}
