// The synthetic sample business file (spec story 145, issue #68): made-up
// records in every module, for developing and testing without real ones.
// Every record goes through the local service's dispatch, so it passes the
// same validation, idempotency and History as the window's own saves, and the
// file stays valid as the schema changes. `bun run sample` (scripts/sample-business.ts)
// is the command; the sample-only passphrase and recovery key are in CONTRIBUTING.md.
import type { RpcName } from "../../../src/shared/rpc-catalogue";
import type { RpcArgsOf } from "../../../src/shared/rpc-schemas";
import type { RpcResult } from "../routes/registry";
import { createHash } from "node:crypto";

import { COUNTRY_PRESETS } from "../../../src/shared/country-presets";
import { addDays } from "../../../src/shared/business-dates";
import { SHIFT_BREAK_MINUTES, WEEKDAY_KEYS } from "../../../src/shared/schedule";
import { SAMPLE_PASSPHRASE } from "./sample-passphrase";
import type { LocalService } from "./service";
import { searchKey } from "../../../src/shared/search";

/** Opens every sample business file: it is derived from a fixed text, so it is public. */
export const SAMPLE_RECOVERY_KEY = "M4UF-ZPBB-K5SM-KOWD-GCND-SG2D-XR2U-JUWS-4FYS-5BLW-2ODW-WIB6-TL5R-TR3A";
const SAMPLE_RECOVERY_SECRET = createHash("sha256").update("kleaf sample business file").digest();

/** The sample is a Greek business: its time zone is the Greek preset's. */
// The GR preset names its time zone.
export const SAMPLE_TIME_ZONE = COUNTRY_PRESETS.GR.locale.timeZone!;
/** The business date the records are placed around unless one is given: fixed, so a seed always gives the same file. */
export const SAMPLE_TODAY = "2026-11-02";

/** Seeded PRNG (mulberry32): the same seed draws the same records. */
function random(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  const money = (min: number, max: number) => Math.round((min + next() * (max - min)) * 100) / 100;
  return { next, int, pick, money };
}

/** A made-up Greek tax ID (AFM) whose check digit holds: 8 random digits, then the mod-11 digit. */
function fabricatedTaxId(rng: ReturnType<typeof random>) {
  const digits = Array.from({ length: 8 }, () => rng.int(0, 9));
  const sum = digits.reduce((total, digit, i) => total + digit * 2 ** (8 - i), 0);
  return [...digits, (sum % 11) % 10].join("");
}

const FIRST_NAMES = ["Αλέξης", "Δανάη", "Ιάσονας", "Μυρτώ", "Φοίβος", "Ναυσικά", "Λέανδρος", "Ερατώ", "Κλέων", "Ισμήνη", "Ορέστης", "Θάλεια"];
const LAST_NAMES = ["Δειγματάς", "Παραδειγμάτου", "Φανταστάκης", "Πλασματίδης", "Ανύπαρκτος", "Εικονικός", "Υποθετίδης", "Δοκιμάκης"];
const COMPANY_WORDS = ["Πυξίδα", "Αλκυόνη", "Ηλιαχτίδα", "Ορίζοντας", "Κυματισμός", "Λευκόπετρα", "Ανεμώνη", "Σταλακτίτης"];
const STREETS = ["Οδός Δοκιμής", "Οδός Παραδείγματος", "Λεωφόρος Φανταστική", "Οδός Δείγματος", "Πλατεία Υποθέσεως"];
const CITIES = [
  { city: "Αθήνα", postalCode: "10431" },
  { city: "Θεσσαλονίκη", postalCode: "54621" },
  { city: "Πάτρα", postalCode: "26221" },
  { city: "Ηράκλειο", postalCode: "71201" },
];
const CAR_MODELS = [
  { make: "Toyota", model: "Yaris" },
  { make: "Fiat", model: "Panda" },
  { make: "Volkswagen", model: "Polo" },
  { make: "Peugeot", model: "208" },
  { make: "Hyundai", model: "i20" },
  { make: "Skoda", model: "Octavia" },
];
const LATIN: Record<string, string> = {
  Α: "a", Β: "v", Γ: "g", Δ: "d", Ε: "e", Ζ: "z", Η: "i", Θ: "th", Ι: "i", Κ: "k", Λ: "l", Μ: "m", Ν: "n", Ξ: "x", Ο: "o",
  Π: "p", Ρ: "r", Σ: "s", Τ: "t", Υ: "y", Φ: "f", Χ: "ch", Ψ: "ps", Ω: "o",
};
const latin = (text: string) =>
  [...searchKey(text).toUpperCase()].map((c) => LATIN[c] ?? (/[A-Z0-9]/.test(c) ? c.toLowerCase() : "")).join("");

// A 1x1 PNG in each of two colours: the sample's attachments (avatars).
const PNG = (rgb: string) => {
  const hex = `89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763${rgb}0000000301010033c5b8e30000000049454e44ae426082`;
  return { mimeType: "image/png" as const, data: Buffer.from(hex, "hex").toString("base64") };
};

export type SampleOptions = {
  /** Draws every made-up value and public id: the same seed (and date) gives the same records. */
  seed?: number;
  /** The business date the records are placed around (YYYY-MM-DD); SAMPLE_TODAY by default. */
  today?: string;
};

/**
 * Creates the sample business file at `path` (a new or empty folder) with
 * `service`, writes every record through dispatch and leaves it unlocked.
 * Returns how many records each RPC wrote.
 */
export async function generateSampleBusiness(service: LocalService, path: string, options: SampleOptions = {}) {
  const seed = options.seed ?? 1;
  const today = options.today ?? SAMPLE_TODAY;
  const rng = random(seed);
  const day = (offset: number) => addDays(today, offset);
  const counts: Record<string, number> = {};
  let mutations = 0;

  // The public ids the service draws come from the seed too (their own stream, so they never shift the records).
  const ids = random(seed ^ 0x5eed);
  const { recoveryKey } = await service.create(path, SAMPLE_PASSPHRASE, { country: "GR" }, {
    recoverySecret: new Uint8Array(SAMPLE_RECOVERY_SECRET),
    publicIdBytes: (bytes) => bytes.map(() => Math.floor(ids.next() * 256)),
  });
  if (recoveryKey !== SAMPLE_RECOVERY_KEY) throw new Error(`The sample recovery key is now ${recoveryKey}: update SAMPLE_RECOVERY_KEY and the docs`);

  const read = <N extends RpcName>(name: N, args = {} as Omit<RpcArgsOf<N>, "clientMutationId">) =>
    service.dispatch(name, args, "desktop") as Promise<RpcResult<N>>;
  // A mutation may not carry undefined values, so optional fields left unset are dropped.
  const write = async <N extends RpcName>(name: N, args: Omit<RpcArgsOf<N>, "clientMutationId">) => {
    counts[name] = (counts[name] ?? 0) + 1;
    return (await service.dispatch(name, { clientMutationId: `sample-${seed}-${++mutations}`, ...JSON.parse(JSON.stringify(args)) }, "desktop")) as RpcResult<N>;
  };

  /** A public id the sample chooses itself: S, the seed and a running number (PREFIX-XXXXXXXX). */
  const sid = (prefix: string, n: number) => `${prefix}-S${String(seed % 1000).padStart(3, "0")}${String(n).padStart(4, "0")}`;
  const person = () => ({ first: rng.pick(FIRST_NAMES), last: rng.pick(LAST_NAMES) });
  const address = () => ({ address: `${rng.pick(STREETS)} ${rng.int(1, 120)}`, ...rng.pick(CITIES) });
  const phone = () => `+30690000${String(rng.int(0, 9999)).padStart(4, "0")}`;
  const email = (name: string) => `${latin(name).slice(0, 24) || "sample"}${rng.int(1, 99)}@example.com`;

  // Every change to a record names the version it read: as a write returned it, or a read gives it.
  await write("settings.updateTimeZone", { timeZone: SAMPLE_TIME_ZONE, expectedVersion: (await read("settings.getSettings")).version });
  await write("businessProfile.saveBusinessProfile", {
    companyName: `${rng.pick(COMPANY_WORDS)} Δείγμα ΙΚΕ`,
    taxId: fabricatedTaxId(rng),
    taxOffice: "Δ.Ο.Υ. Δείγματος",
    ...address(),
    businessProfession: "Συνεργείο, ενοικιάσεις οχημάτων και καταλύματα (δείγμα)",
  });

  const store = await write("locations.upsertLocation", { name: "Κατάστημα", type: "store", ...address(), isDefault: true });
  const warehouse = await write("locations.upsertLocation", { name: "Αποθήκη", type: "warehouse", ...address() });
  const garage = await write("locations.upsertLocation", { name: "Συνεργείο", type: "garage", ...address() });

  const priceList = await write("priceLists.upsertPriceList", { name: "Χονδρική", adjustmentPercent: -10, notes: "Δείγμα" });
  const customers: RpcResult<"customers.upsertCustomer">[] = [];
  for (let i = 0; i < 12; i++) {
    const business = i % 3 === 0;
    const name = person();
    const company = `${rng.pick(COMPANY_WORDS)} ${rng.pick(["ΟΕ", "ΕΠΕ", "ΙΚΕ"])}`;
    customers.push(
      await write("customers.upsertCustomer", {
        customerType: business ? "business" : "individual",
        fullName: business ? company : `${name.first} ${name.last}`,
        companyName: business ? company : null,
        taxId: business || rng.next() < 0.3 ? fabricatedTaxId(rng) : null,
        email: email(business ? company : name.last),
        phone: phone(),
        ...address(),
        country: "GR",
        priceListId: business && i === 0 ? priceList.id : undefined,
      }),
    );
  }
  for (const [i, customer] of customers.slice(0, 2).entries()) {
    await write("customers.updateCustomerAvatar", { id: customer.publicId, file: PNG(i ? "60a0f0" : "f06040"), expectedVersion: customer.version });
  }

  const suppliers: RpcResult<"suppliers.upsertSupplier">[] = [];
  for (const [name, type] of [
    // Types and terms the supplier form offers (SupplierDialog's lists).
    ["Ανταλλακτικά Δείγμα ΑΕ", "distributor"],
    ["Λιπαντικά Φανταστικά ΕΠΕ", "wholesaler"],
    ["Ενέργεια Παράδειγμα ΑΕ", "service_provider"],
    ["Χαρτικά Υποθετικά ΟΕ", "wholesaler"],
    ["Ακίνητα Δοκιμής ΑΕ", "other"],
  ] as const) {
    const contact = person();
    suppliers.push(
      await write("suppliers.upsertSupplier", {
        name,
        legalName: name,
        taxId: fabricatedTaxId(rng),
        email: email(name),
        phone: phone(),
        ...address(),
        country: "GR",
        supplierType: type,
        paymentTerms: "net_30",
        contacts: [{ name: `${contact.first} ${contact.last}`, role: "Πωλήσεις", email: email(contact.last), phone: phone(), isPrimary: true }],
      }),
    );
  }
  await write("suppliers.updateSupplierAvatar", { id: suppliers[0].id, file: PNG("40c080"), expectedVersion: suppliers[0].version });
  const [partsSupplier, oilSupplier, power, paper, landlord] = suppliers;

  const parts = await write("inventory.upsertInventoryCategory", { name: "Ανταλλακτικά" });
  const fluids = await write("inventory.upsertInventoryCategory", { name: "Υγρά" });
  const item = (sku: string, name: string, extra: Record<string, unknown>) =>
    write("inventory.upsertInventoryItem", { sku, name, unit: "pcs", locationId: warehouse.publicId, ...extra });
  const pads = await item("BRK-PAD", "Τακάκια φρένων", {
    barcode: "200000000017", categoryId: parts.id, primarySupplierId: partsSupplier.id, costPrice: 18, sellingPrice: 35, currentStock: 40, minimumStock: 10,
    suppliers: [{ supplierId: partsSupplier.id, costPrice: 18, isPrimary: true }],
  });
  const filter = await item("OIL-FLT", "Φίλτρο λαδιού", { barcode: "200000000024", categoryId: parts.id, primarySupplierId: partsSupplier.id, costPrice: 6, sellingPrice: 14, currentStock: 4, minimumStock: 8 });
  const bulbs = await item("LMP-H7", "Λάμπα H7", { barcode: "200000000031", categoryId: parts.id, costPrice: 3, sellingPrice: 8, currentStock: 25, minimumStock: 5 });
  const wipers = await item("WPR-55", "Υαλοκαθαριστήρας 55cm", { categoryId: parts.id, costPrice: 7, sellingPrice: 16, currentStock: 12, minimumStock: 4 });
  const oil = await item("OIL-5W30", "Λάδι κινητήρα 5W30 (1L)", {
    categoryId: fluids.id, primarySupplierId: oilSupplier.id, costPrice: 6.5, sellingPrice: 12, currentStock: 0, minimumStock: 10, trackingMode: "lot", unit: "l",
  });
  const coolant = await item("CLT-01", "Αντιψυκτικό (1L)", { categoryId: fluids.id, costPrice: 4, sellingPrice: 9, currentStock: 18, minimumStock: 6 });
  await write("inventory.createStockMovement", { itemId: wipers.id, movementType: "out", quantity: 2, notes: "Χρήση στο συνεργείο" });

  const catalog = (name: string, price: number, itemType: "product" | "service" | "bundle", unitLabel: string, extra: Record<string, unknown> = {}) =>
    write("catalog.upsertCatalogItem", { customName: name, defaultPrice: price, itemType, unitLabel, manualTemplate: { templateName: name }, ...extra });
  const service_ = await catalog("Σέρβις αυτοκινήτου", 80, "service", "service", { appointmentDurationMinutes: 60, locationId: garage.publicId });
  const labour = await catalog("Εργασία συνεργείου", 40, "service", "hour", { locationId: garage.publicId });
  const wash = await catalog("Πλύσιμο αυτοκινήτου", 15, "service", "service", { appointmentDurationMinutes: 30 });
  const brakeKit = await catalog("Σετ τακάκια με τοποθέτηση", 95, "product", "pcs", { isMadeInHouse: true });
  await write("productComponents.upsertProductComponent", { productId: brakeKit.id, inventoryItemId: pads.id, quantityRequired: 1 });
  const giftCard = await catalog("Δωροκάρτα", 50, "product", "pcs");
  await catalog("Λάμπα H7", 8, "product", "pcs", { inventoryItemId: bulbs.id });
  const sellable = [service_, labour, wash, brakeKit, giftCard];
  await write("priceLists.upsertPriceList", {
    id: priceList.id, expectedVersion: priceList.version, name: "Χονδρική", adjustmentPercent: -10, notes: "Δείγμα",
    items: [{ catalogItemId: labour.id, minQuantity: 5, unitPrice: 32 }],
  });

  const lineOf = (order: RpcResult<"purchaseOrders.upsertPurchaseOrder">, item: { id: string }) => order.items!.find((line) => line.itemId === item.id)!.id;
  const received = await write("purchaseOrders.upsertPurchaseOrder", {
    supplierId: oilSupplier.id, locationId: warehouse.publicId, status: "ordered", orderDate: day(-40), expectedDate: day(-35),
    items: [{ itemId: oil.id, quantityOrdered: 30, unitPrice: 6.5 }, { itemId: coolant.id, quantityOrdered: 12, unitPrice: 4 }],
  });
  await write("purchaseOrders.receivePurchaseOrder", {
    id: received.id,
    expectedVersion: received.version,
    items: [
      { orderItemId: lineOf(received, oil), quantityReceived: 30, lots: [
        { lotNumber: `L${seed}-A`, quantity: 18, expiryDate: day(20) },
        { lotNumber: `L${seed}-B`, quantity: 12, expiryDate: day(400) },
      ] },
      { orderItemId: lineOf(received, coolant), quantityReceived: 12 },
    ],
  });
  const partial = await write("purchaseOrders.upsertPurchaseOrder", {
    supplierId: partsSupplier.id, locationId: warehouse.publicId, status: "ordered", orderDate: day(-10), expectedDate: day(5),
    items: [{ itemId: filter.id, quantityOrdered: 20, unitPrice: 6 }, { itemId: bulbs.id, quantityOrdered: 30, unitPrice: 3 }],
  });
  await write("purchaseOrders.receivePurchaseOrder", { id: partial.id, expectedVersion: partial.version, items: [{ orderItemId: lineOf(partial, bulbs), quantityReceived: 30 }] });
  await write("purchaseOrders.upsertPurchaseOrder", {
    supplierId: partsSupplier.id, locationId: warehouse.publicId, status: "draft", orderDate: day(0),
    items: [{ itemId: pads.id, quantityOrdered: 20, unitPrice: 18 }],
  });

  await write("inventory.reconcileStockCount", {
    locationId: warehouse.publicId,
    items: [
      { itemId: coolant.id, countedQuantity: 29 },
      { itemId: bulbs.id, countedQuantity: 54 },
    ],
  });

  for (const [supplier, amount, title, offset, paid] of [
    [power, rng.money(90, 160), "Ρεύμα", -25, true],
    [paper, rng.money(20, 60), "Χαρτικά γραφείου", -12, true],
    [power, rng.money(90, 160), "Ρεύμα", -3, false],
    [landlord, 900, "Ενοίκιο", -30, true],
  ] as const) {
    await write("purchaseOrders.upsertPurchaseOrder", {
      supplierId: supplier.id, kind: "expense", subtotal: amount, notes: title, orderDate: day(offset),
      ...(paid ? { paymentStatus: "paid", paidAmount: amount } : {}),
    });
  }
  const rent = await write("recurringExpenses.upsertRecurringExpense", { name: "Ενοίκιο", amount: 900, recurrence: { frequency: "monthly", interval: 1 }, nextDueDate: day(-1), supplierId: landlord.id });
  await write("recurringExpenses.generateRecurringExpenseBill", { id: rent.id, expectedVersion: rent.version });
  await write("recurringExpenses.upsertRecurringExpense", { name: "Ίντερνετ", amount: 35, recurrence: { frequency: "monthly", interval: 1 }, nextDueDate: day(4), supplierId: power.id });
  await write("recurringExpenses.upsertRecurringExpense", { name: "Ασφάλεια καταστήματος", amount: 420, recurrence: { frequency: "yearly", interval: 1 }, nextDueDate: day(90) });

  const sales: { id: string; customer: (typeof customers)[number] | null }[] = [];
  for (let i = 0; i < 24; i++) {
    const id = sid("SAL", i);
    const customer = rng.next() < 0.8 ? rng.pick(customers) : null;
    const lines = Array.from({ length: rng.int(1, 2) }, () => {
      const product = rng.pick(sellable);
      return { catalogItemId: product.id, quantity: rng.int(1, 3), unitPrice: product.defaultPrice };
    });
    const status = i < 3 && customer ? "unpaid" : i === 3 && customer ? "partial" : "paid";
    await write("customerSales.upsertCustomerSale", {
      id, customerId: customer?.publicId, // Old unpaid ones are receivables; the last few fall in the past week, which the register closures cover.
      date: i < 4 ? day(-rng.int(35, 50)) : i >= 20 ? day(19 - i) : day(-rng.int(0, 30)),
      paymentMethod: rng.pick(["cash", "card", "transfer"]),
      paymentStatus: status, ...(status === "unpaid" ? { paidAmount: 0 } : status === "partial" ? { paidAmount: 10 } : {}),
      items: lines,
    });
    sales.push({ id, customer });
  }
  await write("recurringSales.upsertRecurringSale", {
    customerId: customers[0].publicId, paymentMethod: "transfer", recurrence: { frequency: "monthly", interval: 1 }, nextDueDate: day(5),
    items: [{ catalogItemId: wash.id, quantity: 4, unitPrice: wash.defaultPrice }], notes: "Πλύσιμο εταιρικών αυτοκινήτων",
  });
  const withCustomer = sales.filter((sale) => sale.customer);
  // Documents are dated on the sample's day, not the day it is generated.
  const issueDate = day(0);
  const invoice = await write("invoices.createCustomerSaleInvoice", { id: withCustomer[4].id, kind: "invoice", issueDate });
  await write("invoices.createCustomerSaleInvoice", { id: withCustomer[5].id, kind: "receipt", issueDate });
  const second = await write("invoices.createCustomerSaleInvoice", { id: withCustomer[6].id, kind: "invoice", issueDate });
  await write("invoices.createCreditNote", { id: second.id, issueDate });
  await write("invoices.createDeliveryNote", { id: withCustomer[7].id, issueDate });
  await write("invoices.createCustomerSaleInvoice", { id: withCustomer[8].id, draft: true, issueDate });
  await write("fiscalDocuments.upsertFiscalDocument", { channel: "authority_app", documentNumber: `ΑΠΥ-${rng.int(100, 999)}`, authorityMark: `40000${rng.int(1e9, 9e9)}`, invoiceId: invoice.id });
  await write("fiscalDocuments.upsertFiscalDocument", { channel: "fiscal_device", documentNumber: `Z-0001/${rng.int(10, 99)}`, authorityMark: `40000${rng.int(1e9, 9e9)}`, saleId: sales[sales.length - 1].id });

  const quoteLines = () => [{ catalogItemId: labour.id, quantity: rng.int(1, 6), unitPrice: 40 }, { catalogItemId: service_.id, quantity: 1, unitPrice: 80 }];
  const quotes = [];
  for (let i = 0; i < 4; i++) {
    quotes.push(await write("quotes.upsertQuote", { customerId: customers[i].publicId, issueDate: day(-i * 3), validUntil: day(30 - i * 3), items: quoteLines() }));
  }
  await write("quotes.updateQuoteStatus", { id: quotes[1].id, status: "sent", expectedVersion: quotes[1].version });
  await write("quotes.updateQuoteStatus", { id: quotes[2].id, status: "declined", expectedVersion: quotes[2].version });
  await write("quotes.convertToSale", { id: quotes[3].id, saleDate: day(-1), paymentMethod: "card", expectedVersion: quotes[3].version });

  const weekdays = Object.fromEntries(WEEKDAY_KEYS.map((d) => [d, { open: Number(d) <= 5, from: "09:00", to: "17:00" }]));
  const staff: RpcResult<"personnel.upsertPersonnel">[] = [];
  for (const [role, location] of [["Μηχανικός", garage], ["Μηχανικός", garage], ["Πωλήσεις", store], ["Υποδοχή", store]] as const) {
    const name = person();
    staff.push(
      await write("personnel.upsertPersonnel", {
        firstName: name.first, lastName: name.last, employmentType: "full_time", employmentStatus: "active",
        locationId: location.publicId, workingHours: weekdays, bookableServiceIds: role === "Μηχανικός" ? [service_.id, wash.id] : [],
        notes: role,
      }),
    );
  }
  for (const member of staff) {
    for (let offset = -13; offset <= -1; offset++) {
      if (rng.next() < 0.3) continue;
      await write("shifts.upsertShift", { personnelId: member.publicId, date: day(offset), startTime: "09:00", endTime: rng.pick(["15:00", "17:00"]), breakMinutes: SHIFT_BREAK_MINUTES.default });
    }
  }
  // Time off and special hours: a weekly free afternoon, two days off for two of them, special hours, a holiday for everyone.
  await write("staffAvailability.upsertStaffAvailability", {
    personnelIds: [staff[0].publicId], kind: "off", startDate: day(1), endDate: day(1), allDay: false, startTime: "15:00", endTime: "17:00",
    recurrence: { frequency: "weekly", interval: 1 }, notes: "Σεμινάριο",
  });
  await write("staffAvailability.upsertStaffAvailability", {
    personnelIds: [staff[2].publicId, staff[3].publicId], kind: "off", startDate: day(7), endDate: day(8), allDay: true, notes: "Άδεια",
  });
  await write("staffAvailability.upsertStaffAvailability", {
    personnelIds: [staff[3].publicId], kind: "hours", startDate: day(5), endDate: day(5), allDay: false, startTime: "10:00", endTime: "14:00",
  });
  await write("staffAvailability.upsertStaffAvailability", {
    everyone: true, kind: "off", startDate: day(21), endDate: day(21), allDay: true, notes: "Αργία",
  });

  const meeting = await write("calendar.upsertCalendarEvent", {
    title: "Ομαδική συνάντηση", startAt: `${day(2)}T08:00:00.000Z`, endAt: `${day(2)}T09:00:00.000Z`, calendarId: "custom",
    newCalendarTitle: "Εσωτερικά", newCalendarColor: "#2f7d6d",
  });
  await write("calendar.upsertCalendarEvent", { title: "Απογραφή αποθήκης", startAt: day(9), allDay: true, calendarId: meeting.calendarId });
  await write("calendar.upsertCalendarEvent", { title: "Έλεγχος πυροσβεστήρων", startAt: `${day(-4)}T10:00:00.000Z`, endAt: `${day(-4)}T11:00:00.000Z`, calendarId: "custom" });

  for (const [title, stage, followUp] of [
    ["Συμβόλαιο συντήρησης στόλου", "offer", 0],
    ["Ενοικίαση για συνέδριο", "contacted", 3],
    ["Νέος πελάτης από σύσταση", "new", -1],
    ["Ετήσιο σέρβις ταξί", "won", 10],
  ] as const) {
    const contact = person();
    const lead = await write("crm.upsertLead", {
      title, contactName: `${contact.first} ${contact.last}`, email: email(contact.last), phone: phone(),
      source: rng.pick(["referral", "website", "phone"]), valueEstimate: rng.int(5, 60) * 100, nextFollowUpAt: day(followUp),
    });
    // Only converting wins a lead (LEAD_MACHINE): it makes the lead's customer.
    const staged = stage === "new"
      ? lead
      : stage === "won"
        ? await write("crm.convertLead", { id: lead.id, expectedVersion: lead.version })
        : await write("crm.updateLeadStage", { id: lead.id, stage, expectedVersion: lead.version });
    await write("crm.addActivity", { leadId: lead.id, kind: "call", body: "Πρώτη επικοινωνία (δείγμα)", expectedVersion: staged.version });
  }

  const plate = () => `${rng.pick(["ΙΚΧ", "ΝΑΡ", "ΖΚΤ"])}-${rng.int(1000, 9999)}`;
  const vehicle = (ownership: "customer" | "dealer_stock" | "rental_fleet", extra: Record<string, unknown> = {}) =>
    write("vehicles.upsertVehicle", {
      ownership, ...rng.pick(CAR_MODELS), year: rng.int(2012, 2024), licensePlate: plate(), mileage: rng.int(5, 180) * 1000,
      fuelType: rng.pick(["petrol", "diesel", "hybrid"]), locationId: garage.publicId, ...extra,
    });
  const owned = [];
  for (const customer of customers.slice(0, 4)) owned.push(await vehicle("customer", { customerId: customer.publicId }));
  const forSale = [await vehicle("dealer_stock", { licensePlate: null }), await vehicle("dealer_stock", { licensePlate: null })];
  const fleet = [await vehicle("rental_fleet"), await vehicle("rental_fleet"), await vehicle("rental_fleet")];

  const [mechanic, otherMechanic] = staff;
  const appointments = [];
  for (let i = 0; i < 6; i++) {
    const customer = customers[i % 4];
    const date = day(i < 2 ? -i - 1 : i - 1);
    const hour = 9 + (i % 3) * 2;
    appointments.push(
      await write("serviceAppointments.upsertServiceAppointment", {
        personnelId: i % 2 ? otherMechanic.publicId : mechanic.publicId, serviceId: service_.id, vehicleId: owned[i % 4].id,
        customerId: customer.publicId, customerName: customer.fullName, customerPhone: customer.phone,
        scheduledStart: `${date}T${String(hour).padStart(2, "0")}:00`, scheduledEnd: `${date}T${String(hour + 1).padStart(2, "0")}:00`,
        status: i < 2 ? "completed" : "scheduled", appointmentType: "service",
      }),
    );
  }
  const converted = await write("serviceAppointments.convertAppointmentToRepairOrder", { id: appointments[5].publicId, expectedVersion: appointments[5].version });

  const repairLines = () => [
    { lineType: "labor" as const, productServiceId: labour.id, quantity: rng.int(1, 3), unitPrice: 40 },
    { lineType: "part" as const, inventoryItemId: rng.pick([pads, filter, bulbs]).id, quantity: 1, unitPrice: 20 },
  ];
  const done = await write("repairOrders.upsertRepairOrder", { vehicleId: owned[0].id, customerId: customers[0].publicId, technicianId: mechanic.publicId, status: "in_progress", items: repairLines() });
  const completed = await write("repairOrders.completeRepairOrder", { id: done.id, expectedVersion: done.version });
  await write("invoices.createRepairOrderInvoice", { id: done.id, expectedVersion: completed.version, paymentMethod: "card", issueDate: day(0) });
  await write("repairOrders.upsertJobHours", { repairOrderId: done.id, personnelId: mechanic.publicId, date: day(0), hours: 1.5, notes: "Διάγνωση και αποσυναρμολόγηση" });
  await write("repairOrders.upsertJobHours", { repairOrderId: done.id, personnelId: otherMechanic.publicId, date: day(0), hours: 0.75 });
  await write("repairOrders.upsertRepairOrder", { vehicleId: owned[1].id, customerId: customers[1].publicId, technicianId: otherMechanic.publicId, status: "in_progress", items: repairLines() });
  const convertedOrder = (await read("repairOrders.getRepairOrder", { id: converted.repairOrderPublicId }))!;
  await write("repairOrders.upsertRepairOrder", { id: convertedOrder.id, expectedVersion: convertedOrder.version, vehicleId: owned[1].id, customerId: customers[1].publicId, technicianId: convertedOrder.technicianId, status: "draft", items: repairLines() });
  await write("checkInLog.addEntry", { vehiclePlate: plate(), entryType: "wash", notes: "Πελάτης χωρίς ραντεβού" });
  const parking = await write("checkInLog.addEntry", { vehiclePlate: plate(), entryType: "parking" });
  await write("checkInLog.closeEntry", { id: parking.id, expectedVersion: parking.version });

  const closedRental = await write("rentalAgreements.upsertRentalAgreement", {
    vehicleId: fleet[0].id, customerId: customers[5].publicId, pickupAt: day(-12), expectedReturnAt: day(-8), dailyRate: 45, agreementStatus: "active",
  });
  await write("invoices.createVehicleRentalInvoice", { id: closedRental.id, expectedVersion: closedRental.version, actualReturnAt: day(-8), returnMileage: (fleet[0].mileage ?? 0) + 640, paymentMethod: "card" });
  await write("rentalAgreements.upsertRentalAgreement", {
    vehicleId: fleet[1].id, customerId: customers[6].publicId, pickupAt: day(-2), expectedReturnAt: day(3), dailyRate: 40, agreementStatus: "active",
  });
  await write("rentalAgreements.upsertRentalAgreement", {
    vehicleId: fleet[2].id, customerId: customers[7].publicId, pickupAt: day(6), expectedReturnAt: day(9), dailyRate: 40, agreementStatus: "reserved",
  });
  const forSaleAt = (vehicleId: string, askingPrice: number) =>
    write("vehicleSalesListings.upsertVehicleSalesListing", { vehicleId, listingStatus: "available", askingPrice, acquisitionCost: askingPrice * 0.8 });
  await forSaleAt(forSale[0].id, rng.int(80, 160) * 100);
  const sold = await forSaleAt(forSale[1].id, rng.int(80, 160) * 100);
  await write("invoices.createVehicleSaleInvoice", { id: sold.id, expectedVersion: sold.version, soldToCustomerId: customers[8].publicId, soldPrice: sold.askingPrice! - 500, soldAt: day(-5), paymentMethod: "transfer" });

  for (let i = 0; i < 5; i++) {
    const guest = person();
    const checkIn = day(rng.int(-30, 30));
    const nights = rng.int(2, 6);
    const total = nights * rng.int(60, 110);
    await write("bookings.upsertBooking", {
      platform: rng.pick(["airbnb", "booking", "direct"]), propertyName: "Διαμέρισμα Δείγμα", guestName: `${guest.first} ${guest.last}`,
      guestEmail: email(guest.last), guestCountry: rng.pick(["gr", "de", "it", "fr"]), guestPhone: phone(),
      checkInDate: checkIn, checkOutDate: addDays(checkIn, nights), numGuests: rng.int(1, 4),
      totalPrice: total, touristTax: nights * 2, bookingDate: addDays(checkIn, -rng.int(5, 40)),
    });
  }

  // Register closures for each of the last six days money came in, matching the cash and cards of that day.
  const cents = (amount: number) => Math.round(amount * 100) / 100;
  const takings = (await read("customerSales.listCustomerSales")).flatMap((sale) => sale.payments);
  for (let offset = -6; offset <= -1; offset++) {
    const taken = (method: "cash" | "card") =>
      cents(takings.filter((payment) => payment.date === day(offset) && payment.paymentMethod === method).reduce((sum, payment) => sum + payment.amount, 0));
    const [cash, card] = [taken("cash"), taken("card")];
    if (!cash && !card) continue;
    await write("registerClosures.upsertRegisterClosure", {
      locationId: store.publicId, date: day(offset), openingCash: 100, cashSales: cash, cardSales: card,
      totalSales: cents(cash + card), closingCash: cents(100 + cash),
    });
  }

  await write("reports.saveReport", { name: "Πωλήσεις ανά μήνα", config: { source: "customer_sales", metric: { field: "amount", agg: "sum" }, groupBy: "month", chartType: "bar" } });
  await write("reports.saveReport", { name: "Αγορές ανά προμηθευτή", config: { source: "expenses", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier", chartType: "pie" } });

  await read("reminders.listReminders"); // every module is readable at the end
  return { counts, recoveryKey: SAMPLE_RECOVERY_KEY, passphrase: SAMPLE_PASSPHRASE, today, seed };
}

/** Replaces the random recovery slot with one for the documented sample recovery key. */
