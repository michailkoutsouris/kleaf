// Seam 1: the synthetic sample business file (`bun run sample`, issue #68).
// It is generated through the local service's dispatch, so this opens it the
// way the desktop app does and reads every module back through its list call.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import presets from "../../../data/country-presets.json";
import { addDays, dateInTimeZone } from "../../../src/shared/business-dates";
import { openConnection } from "../../src/local/database";
import { ARGON2_FLOOR, parseEnvelope, unwrapWithPassphrase } from "../../src/local/envelope";
import { generateSampleBusiness, SAMPLE_RECOVERY_KEY, SAMPLE_TIME_ZONE, SAMPLE_TODAY } from "../../src/local/sample-business";
import { SAMPLE_PASSPHRASE } from "../../src/local/sample-passphrase";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { createLocalService, type LocalService } from "../../src/local/service";
import { call, tempFolder } from "./helpers";

/** The Greek preset's tax-ID rule, read from the preset data: nine digits, the last a weighted mod-11 check digit. */
function greekTaxIdHolds(id: string) {
  const { format, checksum } = presets.presets.GR.taxId;
  if (!new RegExp(format).test(id)) return false;
  const digits = [...id].map(Number);
  const sum = checksum.weights.reduce((total, weight, i) => total + weight * digits[i], 0);
  return (sum % checksum.modulus) % 10 === digits[8];
}

// Needs attention reads the computer's clock, so the records are placed around the real today.
const TODAY = dateInTimeZone(SAMPLE_TIME_ZONE);

/** `today` undefined: the generator's own default date. */
async function generated(seed: number, today: string | undefined = TODAY) {
  const path = join(await tempFolder(), `Sample ${seed}.kleaf`);
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await generateSampleBusiness(service, path, { seed, today });
  await service.lock();
  return path;
}

/** Opens a business file as the desktop app does: select it locked, then unlock. */
async function opened(path: string, secret: { passphrase: string } | { recoveryKey: string }) {
  const service = createLocalService({ argon2: ARGON2_FLOOR });
  await service.open(path);
  await service.unlock(secret);
  return service;
}

/** Each module's list call, and the rows it returned. */
async function moduleRows(service: LocalService) {
  const items = await call(service, "inventory.listInventoryItems");
  const lotItem = items.find((item: any) => item.trackingMode === "lot");
  const invoices = await call(service, "invoices.listInvoices");
  // Wide enough for files placed around the generator's default date and around today.
  const calendar = await call(service, "calendar.listCalendarPageData", { from: addDays(SAMPLE_TODAY, -60), to: addDays(TODAY, 60) });
  const customers = await call(service, "customers.listCustomers");
  const suppliers = await call(service, "suppliers.listSuppliers");
  return {
    locations: await call(service, "locations.listLocations"),
    customers,
    suppliers,
    priceLists: await call(service, "priceLists.listPriceLists"),
    catalog: await call(service, "catalog.listCatalogItems"),
    inventory: items,
    stockMovements: await call(service, "inventory.listStockMovements"),
    lots: lotItem ? await call(service, "tracking.listLots", { itemId: lotItem.id }) : [],
    stockCounts: await call(service, "inventory.listStockCounts"),
    purchaseOrders: await call(service, "purchaseOrders.listPurchaseOrders"),
    receivedOrders: (await call(service, "purchaseOrders.listPurchaseOrders")).filter((po: any) => ["partial", "received"].includes(po.status)),
    expenses: (await call(service, "pageData.getExpensesPageData")).bills,
    recurringExpenses: await call(service, "recurringExpenses.listRecurringExpenses"),
    recurringSales: await call(service, "recurringSales.listRecurringSales"),
    sales: await call(service, "customerSales.listCustomerSales"),
    receivables: (await call(service, "receivables.getAging")).rows,
    quotes: await call(service, "quotes.listQuotes"),
    invoices: invoices.filter((doc: any) => doc.documentKind === "invoice"),
    creditNotes: invoices.filter((doc: any) => doc.documentKind === "credit_note"),
    registerClosures: (await call(service, "registerClosures.listRegisterClosures")).items,
    staff: await call(service, "personnel.listPersonnel"),
    shifts: await call(service, "shifts.listShifts", { from: addDays(TODAY, -60), to: addDays(TODAY, 60) }),
    calendarEvents: calendar.events.filter((event: any) => event.source === "custom"),
    leads: await call(service, "crm.listLeads"),
    appointments: await call(service, "serviceAppointments.listServiceAppointments"),
    vehicles: await call(service, "vehicles.listVehicles"),
    repairOrders: await call(service, "repairOrders.listRepairOrders"),
    jobHours: await call(service, "repairOrders.listJobHours"),
    checkInLog: await call(service, "checkInLog.listEntries"),
    rentals: await call(service, "rentalAgreements.listRentalAgreements"),
    vehicleSalesListings: await call(service, "vehicleSalesListings.listVehicleSalesListings"),
    bookings: await call(service, "bookings.listBookings"),
    fiscalDocuments: await call(service, "fiscalDocuments.listFiscalDocuments"),
    savedReports: await call(service, "reports.listReports"),
    attachments: [...customers, ...suppliers].filter((record: any) => record.avatarUrl),
  } as Record<string, any[]>;
}

describe("the sample business file", () => {
  it("opens with the sample passphrase, passes the integrity and foreign-key checks, and every module lists rows", async () => {
    const path = await generated(1);
    const service = await opened(path, { passphrase: SAMPLE_PASSPHRASE });

    const envelope = parseEnvelope(await readFile(join(path, BUSINESS_FILE.envelope), "utf8"));
    const raw = openConnection(join(path, BUSINESS_FILE.database), await unwrapWithPassphrase(envelope, SAMPLE_PASSPHRASE), {
      readOnly: true,
    }).raw;
    try {
      expect(raw.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
      expect(raw.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {
      raw.close();
    }

    const rows = await moduleRows(service);
    const empty = Object.entries(rows).filter(([, list]) => !list.length).map(([module]) => module);
    expect(empty).toEqual([]);

    // Suppliers carry a type and terms the supplier form can show (SupplierDialog's lists).
    for (const supplier of rows.suppliers) {
      expect(["manufacturer", "distributor", "wholesaler", "retailer", "service_provider", "other"]).toContain(supplier.supplierType);
      expect(["immediate", "net_7", "net_15", "net_30", "net_45", "net_60", "net_90", "custom"]).toContain(supplier.paymentTerms);
    }

    // History shows the generated changes, attributed like the window's own. A stock movement, lot or
    // count is in its item's History, and a record another one wrote (a rental's sale, a repair order's
    // check-in) in that one's, so a module passes when one of its rows has History. Saved reports are
    // config and receivables a read, so neither has any.
    const itemOf = (row: any) => row.itemId ?? row.items?.[0]?.itemId;
    const historyOf: Record<string, (row: any) => string> = { stockMovements: itemOf, lots: itemOf, stockCounts: itemOf };
    const missing: string[] = [];
    for (const [module, list] of Object.entries(rows)) {
      if (module === "savedReports" || module === "receivables") continue;
      let found = false;
      for (const row of list) {
        const id = historyOf[module]?.(row) ?? row.publicId ?? row.recordId ?? row.id;
        const { entries } = await call(service, "activity.list", { entityId: id });
        expect(entries.every((entry: any) => entry.changeSource === "desktop")).toBe(true);
        if ((found = entries.length > 0)) break;
      }
      if (!found) missing.push(module);
    }
    expect(missing).toEqual([]);

    // The dashboard has something to show: takings that match the day's sales, and every kind of Needs attention.
    const dashboard = await call(service, "pageData.getDashboardPageData");
    expect({ sales: dashboard.sales.length > 0, bills: dashboard.bills.length > 0 }).toEqual({ sales: true, bills: true });
    expect(rows.registerClosures.flatMap((closure) => closure.warnings)).toEqual([]);
    const { reminders } = await call(service, "reminders.listReminders");
    expect(new Set(reminders.map((reminder: any) => reminder.category))).toEqual(
      new Set(["low_stock", "receivable", "bill_due", "appointment", "recurring_due", "recurring_sale", "expiring_lot", "follow_up"]),
    );
    await service.lock();
  });

  it("opens with the documented recovery key", async () => {
    const path = await generated(1);
    const service = await opened(path, { recoveryKey: SAMPLE_RECOVERY_KEY });
    expect((await call(service, "customers.listCustomers")).length).toBeGreaterThan(0);
    await service.lock();
  });

  it("holds only fabricated tax IDs that pass the business country's checksum", async () => {
    const path = await generated(1);
    const service = await opened(path, { passphrase: SAMPLE_PASSPHRASE });
    const taxIds = [
      ...(await call(service, "customers.listCustomers")).map((c: any) => c.taxId),
      ...(await call(service, "suppliers.listSuppliers")).map((s: any) => s.taxId),
      (await call(service, "businessProfile.getBusinessProfile")).taxId,
    ].filter(Boolean);
    expect(taxIds.length).toBeGreaterThan(3);
    for (const taxId of taxIds) expect(greekTaxIdHolds(taxId), taxId).toBe(true);
    const emails = (await call(service, "customers.listCustomers")).map((c: any) => c.email).filter(Boolean);
    for (const email of emails) expect(email).toMatch(/@example\.(com|org|net)$/);
    await service.lock();
  });

  it("holds the same records, public ids included, for the same seed on any day, and others for another seed (SPE-29)", async () => {
    // The moments things were written differ (a receipt is dated the day it is recorded, a customer
    // with no customer-since date reads the day it was added); everything else is the seed's.
    const comparable = async (path: string) => {
      const service = await opened(path, { passphrase: SAMPLE_PASSPHRASE });
      const rows = await moduleRows(service);
      await service.lock();
      const strip = (value: unknown): unknown =>
        Array.isArray(value)
          ? value.map(strip).map((v) => JSON.stringify(v)).sort()
          : value && typeof value === "object"
            ? Object.fromEntries(
                Object.entries(value)
                  .filter(([key]) => !/(At|Time|Url|Key)$|^(version|createdBy|updatedBy|receivedDate|receiptDate|customerSince)$/.test(key) || /^(scheduled|pickup|expectedReturn|actualReturn|startAt|endAt|nextFollowUpAt)/.test(key))
                  .map(([key, v]) => [key, strip(v)]),
              )
            : typeof value === "string"
              ? value.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "<uuid>")
              : value;
      return strip(rows);
    };
    const first = await comparable(await generated(1, undefined));
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2031-02-03T10:00:00Z") }); // generated on another day
    let again: string;
    try {
      again = await generated(1, undefined);
    } finally {
      vi.useRealTimers();
    }
    expect(await comparable(again)).toEqual(first);
    expect(await comparable(await generated(2, undefined))).not.toEqual(first);
  }, 120_000);
});
