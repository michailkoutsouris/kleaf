// The report builder's whitelisted aggregation engine and saved-report CRUD on
// a fresh business file through the local service's dispatch. Rows are seeded
// with raw SQL. The source registry is the whitelist and the injection
// boundary: every selection is checked against it and only values are bound.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { addDays, startOfDayInTimeZone } from "../../../src/shared/business-dates";
import { en } from "../../../src/lib/translations/en";
import { addLocation, call, mutate, freshBusinessFile, inspect, changeSettings } from "./helpers";

const report = (service: LocalService, args: Record<string, unknown>) => call(service, "reports.getReportData", args);

/** key → value of a report's rows, for comparing groups and values at once. */
const values = (result: { rows: Array<{ key: string; value: number }> }) =>
  Object.fromEntries(result.rows.map((r) => [r.key, r.value]));

/** Two suppliers and four purchase orders, one of them soft-deleted. */
async function purchaseOrdersFile() {
  const file = await freshBusinessFile();
  const db = await inspect(file.path, { writable: true });
  const supplier = (publicId: string, name: string) =>
    db.run(
      `INSERT INTO inventory_suppliers (id, created_at, updated_at, public_id, name) VALUES (?, 0, 0, ?, ?)`,
      crypto.randomUUID(), publicId, name,
    );
  const order = (publicId: string, supplierId: string, orderDate: string, total: number, status: string, deleted = false) =>
    db.run(
      `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, order_date, total_amount, status, deleted_at)
       VALUES (?, 0, 0, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(), publicId, supplierId, orderDate, total, status, deleted ? 1 : null,
    );
  supplier("SUP-AAAA1111", "Acme Ltd");
  supplier("SUP-BBBB2222", "Beta Co");
  order("POR-A0000001", "SUP-AAAA1111", "2026-05-10", 100, "received");
  order("POR-A0000002", "SUP-AAAA1111", "2026-06-15", 200, "received");
  order("POR-B0000003", "SUP-BBBB2222", "2026-06-20", 50, "draft");
  order("POR-D0000004", "SUP-AAAA1111", "2026-06-25", 999, "received", true);
  return { ...file, db };
}

const SUM_TOTAL = { source: "expenses", metric: { field: "total_amount", agg: "sum" } };

describe("the aggregation", () => {
  it("groups by supplier with their names, leaves out deleted rows and sorts by value", async () => {
    const { service } = await purchaseOrdersFile();

    const bySupplier = await report(service, { ...SUM_TOTAL, groupBy: "supplier" });

    expect(bySupplier.rows).toEqual([
      expect.objectContaining({ key: "SUP-AAAA1111", label: "Acme Ltd", value: 300, count: 2 }),
      expect.objectContaining({ key: "SUP-BBBB2222", label: "Beta Co", value: 50, count: 1 }),
    ]);
    expect(bySupplier.meta).toMatchObject({ metricMoney: true, groupKind: "fk-supplier", count: 2 });
  });

  it("buckets by month in label order, groups by status and counts records", async () => {
    const { service } = await purchaseOrdersFile();

    const byMonth = await report(service, { ...SUM_TOTAL, groupBy: "month" });
    expect(byMonth.rows.map((r: any) => [r.key, r.value])).toEqual([["2026-05", 100], ["2026-06", 250]]);
    expect(values(await report(service, { ...SUM_TOTAL, groupBy: "status" }))).toEqual({ received: 300, draft: 50 });

    const counts = await report(service, { source: "expenses", metric: { field: "__count", agg: "count" }, groupBy: "supplier" });
    expect(values(counts)).toEqual({ "SUP-AAAA1111": 2, "SUP-BBBB2222": 1 });
    expect(counts.meta.metricMoney).toBe(false);
  });

  it("filters by a dimension and a date range: one supplier's order values for one month", async () => {
    const { service } = await purchaseOrdersFile();

    const filtered = await report(service, { ...SUM_TOTAL, groupBy: "month", filters: [{ field: "supplier", value: "SUP-AAAA1111" }] });
    expect(values(filtered)).toEqual({ "2026-05": 100, "2026-06": 200 });
    // What each filter picked, by its name.
    expect(filtered.meta.filterLabels).toEqual([{ field: "supplier", label: "Acme Ltd" }]);

    const june = { dateRange: { from: "2026-06-01", to: "2026-06-30" } };
    expect(values(await report(service, { ...SUM_TOTAL, groupBy: "supplier", ...june }))).toEqual({
      "SUP-AAAA1111": 200,
      "SUP-BBBB2222": 50,
    });
    const example = await report(service, {
      ...SUM_TOTAL,
      groupBy: "supplier",
      filters: [{ field: "supplier", value: "SUP-AAAA1111" }],
      ...june,
    });
    expect(values(example)).toEqual({ "SUP-AAAA1111": 200 });
  });
});

// Every source in the catalog, seeded with the same four records: two in the
// first quarter of 2026 (in different months), one in the second and one in
// 2027. `seed` writes one record of `amount` dated `date` with raw SQL.
type Seed = (db: Awaited<ReturnType<typeof inspect>>, n: number, date: string, amount: number) => unknown;
const ZONE = "Pacific/Auckland"; // ahead of UTC: a moment's business day differs from its UTC day
const SOURCES: Array<{ source: string; fields: Array<{ field: string; money: boolean; aggs: string[] }>; seed: Seed }> = [
  {
    source: "expenses",
    fields: [{ field: "total_amount", money: true, aggs: ["sum", "avg", "min", "max"] }],
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, kind, order_date, total_amount, notes)
         VALUES (?, 0, 0, ?, 'SUP-MATRIX01', 'expense', ?, ?, 'Rent')`,
        crypto.randomUUID(), `POR-E000000${n}`, date, amount,
      ),
  },
  {
    source: "customer_sales",
    fields: [{ field: "amount", money: true, aggs: ["sum", "avg", "min", "max"] }],
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO customer_sales (id, created_at, updated_at, public_id, sale_date, amount, payment_method) VALUES (?, 0, 0, ?, ?, ?, 'cash')`,
        crypto.randomUUID(), `SAL-M000000${n}`, date, amount,
      ),
  },
  {
    source: "invoices",
    fields: [{ field: "gross", money: true, aggs: ["sum", "avg", "min", "max"] }],
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO invoices (id, created_at, updated_at, public_id, source_type, source_id, document_number,
           document_kind, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels)
         VALUES (?, 0, 0, ?, 'manual', ?, ?, 'invoice', 'en', ?, 'EUR', '{}', '{}', '[]', ?, '{}')`,
        crypto.randomUUID(), `INV-M000000${n}`, `INV-M000000${n}`, `A-${n}`, date,
        JSON.stringify({ netAmount: amount, vatAmount: 0, grossAmount: amount }),
      ),
  },
  {
    source: "repair_orders",
    fields: [{ field: "total_amount", money: true, aggs: ["sum", "avg", "min", "max"] }],
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO repair_orders (id, created_at, updated_at, public_id, vehicle_id, status, opened_at, total_amount)
         VALUES (?, 0, 0, ?, 'VEH-MATRIX01', 'open', ?, ?)`,
        crypto.randomUUID(), `ROR-M000000${n}`, date, amount,
      ),
  },
  {
    source: "rental_agreements",
    fields: [{ field: "total_amount", money: true, aggs: ["sum", "avg", "min", "max"] }],
    // Picked up at a local date and time, as the rental dialog saves it.
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO rental_agreements (id, created_at, updated_at, public_id, vehicle_id, pickup_at, expected_return_at,
           daily_rate, total_amount, payment_status, agreement_status)
         VALUES (?, 0, 0, ?, 'VEH-MATRIX01', ?, ?, 10, ?, 'unpaid', 'active')`,
        crypto.randomUUID(), `RNT-M000000${n}`, `${date}T23:30`, `${date}T23:45`, amount,
      ),
  },
  {
    source: "stock_movements",
    fields: [
      { field: "quantity", money: false, aggs: ["sum", "avg", "min", "max"] },
      { field: "unit_cost", money: true, aggs: ["avg", "min", "max"] },
    ],
    // A moment at 01:00 on that business day, which is still the day before in UTC.
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO inventory_stock_movements (id, created_at, updated_at, public_id, inventory_item_id, movement_type, quantity, unit_cost)
         VALUES (?, ?, 0, ?, 'ITM-MATRIX01', 'in', ?, ?)`,
        crypto.randomUUID(), startOfDayInTimeZone(date, ZONE) + 3_600_000, `MOV-M000000${n}`, amount, amount,
      ),
  },
  {
    source: "register_closures",
    fields: [{ field: "total_sales", money: true, aggs: ["sum", "avg", "min", "max"] }],
    seed: (db, n, date, amount) =>
      db.run(
        `INSERT INTO register_closures (id, created_at, updated_at, public_id, date, cash_sales, card_sales, total_sales, closing_cash)
         VALUES (?, 0, 0, ?, ?, 0, 0, ?, 0)`,
        crypto.randomUUID(), `RCL-M000000${n}`, date, amount,
      ),
  },
];

const RECORDS: Array<[string, number]> = [
  ["2026-02-03", 10],
  ["2026-03-31", 20.5],
  ["2026-05-20", 30],
  ["2027-01-02", 5],
];

// Worked by hand from RECORDS.
const BY_QUARTER: Record<string, Record<string, number>> = {
  sum: { "2026-Q1": 30.5, "2026-Q2": 30, "2027-Q1": 5 },
  avg: { "2026-Q1": 15.25, "2026-Q2": 30, "2027-Q1": 5 },
  min: { "2026-Q1": 10, "2026-Q2": 30, "2027-Q1": 5 },
  max: { "2026-Q1": 20.5, "2026-Q2": 30, "2027-Q1": 5 },
  count: { "2026-Q1": 2, "2026-Q2": 1, "2027-Q1": 1 },
};
const BY_YEAR = (money: boolean): Record<string, Record<string, number>> => ({
  sum: { "2026": 60.5, "2027": 5 },
  avg: { "2026": money ? 20.17 : 20.167, "2027": 5 }, // 60.5 / 3, rounded to the cent (money) or the thousandth (quantity)
  min: { "2026": 10, "2027": 5 },
  max: { "2026": 30, "2027": 5 },
  count: { "2026": 3, "2027": 1 },
});

describe("every source in the catalog", () => {
  it.each(SOURCES)("$source: groups and values for every aggregation, by day, month, quarter and year", async ({ source, fields, seed }) => {
    const { service, path } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: ZONE });
    const db = await inspect(path, { writable: true });
    RECORDS.forEach(([date, amount], i) => seed(db, i + 1, date, amount));

    const schema = await call(service, "reports.getReportSchema");
    const offered = schema.sources.find((s: any) => s.key === source);
    // The count metric's field is the schema's own sentinel: the client reads it from here.
    expect(schema.countMetric).toBe("__count");
    expect(offered.metrics).toContainEqual(expect.objectContaining({ field: schema.countMetric, aggs: ["count"] }));

    for (const { field, money, aggs } of fields) {
      expect(offered.metrics.find((m: any) => m.field === field)).toMatchObject({ aggs, money });
      for (const agg of [...aggs, "count"]) {
        const metric = { field: agg === "count" ? "__count" : field, agg };
        expect(values(await report(service, { source, metric, groupBy: "quarter" })), `${field} ${agg} by quarter`).toEqual(BY_QUARTER[agg]);
        expect(values(await report(service, { source, metric, groupBy: "year" })), `${field} ${agg} by year`).toEqual(BY_YEAR(money)[agg]);
      }
      // One record per day and month, so every aggregation gives the record's own amount.
      const single = { source, metric: { field, agg: aggs[0] } };
      expect(values(await report(service, { ...single, groupBy: "day" }))).toEqual(Object.fromEntries(RECORDS));
      expect(values(await report(service, { ...single, groupBy: "month" }))).toEqual({
        "2026-02": 10,
        "2026-03": 20.5,
        "2026-05": 30,
        "2027-01": 5,
      });
      // The date range takes whole business days, from the first to the last.
      expect(values(await report(service, { ...single, groupBy: "day", dateRange: { from: "2026-02-03", to: "2026-03-31" } }))).toEqual({
        "2026-02-03": 10,
        "2026-03-31": 20.5,
      });
    }
  });
});

describe("the whitelist", () => {
  const refused = { status: 400, code: "VALIDATION_ERROR" };

  it("refuses an unknown source, metric, aggregation, dimension or filter field before any SQL runs", async () => {
    const { service, path } = await purchaseOrdersFile();

    await expect(report(service, { source: "users; DROP TABLE customers", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier" })).rejects.toMatchObject({ ...refused, message: "Unknown report source" });
    await expect(report(service, { source: "constructor", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier" })).rejects.toMatchObject({ ...refused, message: "Unknown report source" });
    await expect(report(service, { ...SUM_TOTAL, metric: { field: "secret_column", agg: "sum" }, groupBy: "supplier" })).rejects.toMatchObject({ ...refused, message: "Unknown metric" });
    await expect(report(service, { ...SUM_TOTAL, metric: { field: "total_amount", agg: "median" }, groupBy: "supplier" })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    // unit_cost offers average, minimum and maximum only.
    await expect(report(service, { source: "stock_movements", metric: { field: "unit_cost", agg: "sum" }, groupBy: "movement_type" })).rejects.toMatchObject({
      ...refused,
      message: "Unsupported aggregation for this metric",
      details: { fields: [{ field: "metric.agg", allowed: ["avg", "min", "max"] }] },
    });
    await expect(report(service, { ...SUM_TOTAL, groupBy: "'; DROP TABLE purchase_orders; --" })).rejects.toMatchObject({ ...refused, message: "Unknown group-by dimension" });
    await expect(report(service, { ...SUM_TOTAL, groupBy: "toString" })).rejects.toMatchObject({ ...refused, message: "Unknown group-by dimension" });
    await expect(report(service, { ...SUM_TOTAL, groupBy: "status", filters: [{ field: "1=1 OR status", value: "x" }] })).rejects.toMatchObject({ ...refused, message: "Unknown filter field" });
    await expect(call(service, "reports.getFilterOptions", { source: "expenses", field: "notes" })).rejects.toMatchObject({ ...refused, message: "Unknown filter field" });

    expect((await inspect(path)).all("SELECT count(*) AS n FROM purchase_orders")).toEqual([{ n: 4 }]);
  });

  it("matches a filter value containing SQL text as a literal value and changes no data", async () => {
    const { service, path } = await purchaseOrdersFile();
    const injected = "EUR' OR '1'='1'; DELETE FROM purchase_orders; --";
    const filtered = () => report(service, { ...SUM_TOTAL, groupBy: "currency", filters: [{ field: "currency", value: injected }] });

    const result = await filtered();

    expect(result.rows).toEqual([]);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM purchase_orders")).toEqual([{ n: 4 }]);
    // The same text stored as a value is found as that value.
    const writable = await inspect(path, { writable: true });
    writable.run(
      `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, order_date, total_amount, currency)
       VALUES (?, 0, 0, 'POR-I0000005', 'SUP-AAAA1111', '2026-06-01', 7, ?)`,
      crypto.randomUUID(), injected,
    );
    expect(values(await filtered())).toEqual({ [injected]: 7 });
  });

  it("refuses a filter value the field never holds, naming the ones it does, and a period that ends before it starts", async () => {
    const { service } = await purchaseOrdersFile();
    await expect(report(service, { ...SUM_TOTAL, groupBy: "supplier", dateRange: { from: "2026-06-30", to: "2026-06-01" } })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(report(service, { ...SUM_TOTAL, groupBy: "supplier", filters: [{ field: "status", value: "recieved" }] })).rejects.toMatchObject({
      message: "Unknown filter value",
      details: { fields: [{ field: "filters[0].value", allowed: expect.arrayContaining(["received", "draft"]) }] },
    });
  });
});

describe("money totals", () => {
  it("come back rounded to 2 decimals after summing, with no floating-point residue", async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    const sale = (n: number, date: string, amount: number) =>
      db.run(
        `INSERT INTO customer_sales (id, created_at, updated_at, public_id, sale_date, amount, payment_method) VALUES (?, 0, 0, ?, ?, ?, 'cash')`,
        crypto.randomUUID(), `SAL-R000000${n}`, date, amount,
      );
    sale(1, "2026-04-01", 0.1);
    sale(2, "2026-04-02", 0.2);
    sale(3, "2026-05-01", 1.1);
    sale(4, "2026-05-02", 2.2);
    const sum = { source: "customer_sales", metric: { field: "amount", agg: "sum" } };

    expect(values(await report(service, { ...sum, groupBy: "month" }))).toEqual({ "2026-04": 0.3, "2026-05": 3.3 });
    const all = await report(service, { ...sum, groupBy: "payment_method" });
    expect(values(all)).toEqual({ cash: 3.6 });
    expect(all.meta.totals).toEqual([{ currency: "EUR", total: 3.6, average: 3.6 }]);
    expect(values(await report(service, { source: "customer_sales", metric: { field: "amount", agg: "avg" }, groupBy: "month" }))).toEqual({
      "2026-04": 0.15,
      "2026-05": 1.65,
    });
  });
});

describe("averages, lowest and highest", () => {
  it("are over the records that have the metric, never a zero for the ones without it", async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    db.run(`INSERT INTO vehicles (id, created_at, updated_at, public_id, ownership, make, model) VALUES (?, 0, 0, 'VEH-AAAA1111', 'rental_fleet', 'Fiat', 'Panda')`, crypto.randomUUID());
    const rental = (n: number, status: string, pickup: string, deposit: number | null) =>
      db.run(
        `INSERT INTO rental_agreements (id, created_at, updated_at, public_id, vehicle_id, agreement_status, payment_status, pickup_at, expected_return_at, daily_rate, total_amount, deposit_amount)
         VALUES (?, 0, 0, ?, 'VEH-AAAA1111', ?, 'unpaid', ?, ?, 10, 10, ?)`,
        crypto.randomUUID(), `RNT-A000000${n}`, status, pickup, pickup, deposit,
      );
    rental(1, "completed", "2026-01-10T09:00", 100);
    rental(2, "completed", "2026-02-10T09:00", 400);
    rental(3, "completed", "2026-03-10T09:00", null);
    rental(4, "cancelled", "2026-04-10T09:00", null);
    const deposits = (agg: string) => report(service, { source: "rental_agreements", metric: { field: "deposit_amount", agg }, groupBy: "agreement_status" });

    const average = await deposits("avg");
    expect(average.rows.map((r: any) => [r.key, r.label, r.value])).toEqual([["completed", "Completed", 250]]);
    expect(average.meta.totals).toEqual([{ currency: "EUR", total: 250, average: 250 }]);
    expect((await deposits("min")).meta.totals[0].total).toBe(100);
    expect((await deposits("max")).meta.totals[0].total).toBe(400);
    // A sum of nothing is nothing.
    expect(values(await deposits("sum"))).toEqual({ completed: 500, cancelled: 0 });
  });
});

describe("a report with more groups than it shows", () => {
  it("still totals every record, and says how many groups there are", async () => {
    const { service, path } = await freshBusinessFile();
    const db = await inspect(path, { writable: true });
    for (let n = 0; n < 120; n += 1) {
      const customer = `CUS-A${String(n).padStart(7, "0")}`;
      db.run(`INSERT INTO customers (id, created_at, updated_at, public_id, full_name) VALUES (?, 0, 0, ?, ?)`, crypto.randomUUID(), customer, `Customer ${n}`);
      db.run(
        `INSERT INTO customer_sales (id, created_at, updated_at, public_id, customer_id, sale_date, amount, payment_method) VALUES (?, 0, 0, ?, ?, ?, 10, 'cash')`,
        crypto.randomUUID(), `SAL-A${String(n).padStart(7, "0")}`, customer, addDays("2026-01-01", n),
      );
    }
    const sum = { source: "customer_sales", metric: { field: "amount", agg: "sum" } };

    const byCustomer = await report(service, { ...sum, groupBy: "customer" });
    expect(byCustomer.rows).toHaveLength(100);
    expect(byCustomer.meta).toMatchObject({ count: 120, records: 120, totals: [{ currency: "EUR", total: 1200, average: 10 }] });
    // Time has no largest buckets to stop at: every day shows.
    expect((await report(service, { ...sum, groupBy: "day" })).rows).toHaveLength(120);
  });
});

describe("what a source counts", () => {
  it("counts every live purchase order as an expense, and invoices by the books rule", async () => {
    const { service, path } = await purchaseOrdersFile();
    const db = await inspect(path, { writable: true });
    // POR-A0000002 stays an order and still counts, as the Expenses tab lists it; POR-C… is cancelled.
    db.run(
      `INSERT INTO purchase_orders (id, created_at, updated_at, public_id, supplier_id, order_date, total_amount, status)
       VALUES (?, 0, 0, 'POR-C0000005', 'SUP-BBBB2222', '2026-06-21', 40, 'cancelled')`,
      crypto.randomUUID(),
    );
    db.run(`UPDATE purchase_orders SET kind = 'expense' WHERE public_id <> 'POR-A0000002'`);
    const invoice = (id: string, kind: string, number: string | null, gross: number, cancelledAt: number | null = null) =>
      db.run(
        `INSERT INTO invoices (id, created_at, updated_at, public_id, source_type, source_id, document_number,
           document_kind, language, issue_date, currency, issuer_snapshot, customer_snapshot, line_items, totals, labels, cancelled_at)
         VALUES (?, 0, 0, ?, 'manual', ?, ?, ?, 'en', '2026-06-10', 'EUR', '{}', '{}', '[]', ?, '{}', ?)`,
        crypto.randomUUID(), id, id, number, kind, JSON.stringify({ netAmount: gross, vatAmount: 0, grossAmount: gross }), cancelledAt,
      );
    invoice("INV-LIVE0001", "invoice", "INV-1", 120);
    invoice("INV-KEPT0001", "receipt", "RCT-1", 30);
    invoice("INV-VOID0001", "invoice", "INV-2", 999, 1);
    invoice("INV-DRAFT001", "invoice", null, 999);
    invoice("INV-DLN00001", "delivery_note", "DLN-1", 999);
    // A credit note counts negative, so the credited invoice nets to zero.
    invoice("INV-CRN00001", "credit_note", "CRN-1", 120);

    const bySupplier = { metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier" };
    expect(values(await report(service, { source: "expenses", ...bySupplier }))).toEqual({ "SUP-AAAA1111": 300, "SUP-BBBB2222": 50 });
    expect(values(await report(service, { source: "expenses", metric: { field: "total_amount", agg: "sum" }, groupBy: "kind" }))).toEqual({
      expense: 150,
      order: 200,
    });
    const gross = { source: "invoices", metric: { field: "gross", agg: "sum" } };
    expect(values(await report(service, { ...gross, groupBy: "document_kind" }))).toEqual({ invoice: 120, receipt: 30, credit_note: -120 });
    expect(values(await report(service, { ...gross, groupBy: "month" }))).toEqual({ "2026-06": 30 });
  });
});

describe("items sold", () => {
  it("adds up what each catalog item sold, a sale's date, customer and currency on its lines, and no line of a deleted sale", async () => {
    const { service } = await freshBusinessFile();
    await addLocation(service);
    const customer = await mutate(service, "customers.upsertCustomer", { fullName: "Alice", country: "GRC" });
    const [wash, wax] = await Promise.all(
      ["Wash", "Wax"].map((customName) => mutate(service, "catalog.upsertCatalogItem", { customName, itemType: "service", unitLabel: "pcs", defaultPrice: 10, manualTemplate: { templateName: customName } })),
    );
    const sell = (date: string, items: unknown[], customerId?: string) => mutate(service, "customerSales.upsertCustomerSale", { date, paymentMethod: "cash", ...(customerId ? { customerId } : {}), items });
    await sell("2026-03-02", [{ catalogItemId: wash.id, quantity: 3 }, { catalogItemId: wax.id, quantity: 1, unitPrice: 50 }], customer.publicId);
    await sell("2026-03-20", [{ catalogItemId: wash.id, quantity: 2 }]);
    await sell("2026-04-01", [{ catalogItemId: wash.id, quantity: 7 }]);
    const gone = await sell("2026-03-05", [{ catalogItemId: wax.id, quantity: 9 }]);
    await mutate(service, "customerSales.deleteCustomerSale", { id: gone.id, expectedVersion: gone.version });
    const march = { source: "sold_items", dateRange: { from: "2026-03-01", to: "2026-03-31" } };

    const units = await report(service, { ...march, metric: { field: "quantity", agg: "sum" }, groupBy: "item" });
    expect(units.rows.map((row: any) => [row.label, row.value])).toEqual([["Wash", 5], ["Wax", 1]]);
    const money = await report(service, { ...march, metric: { field: "line_total", agg: "sum" }, groupBy: "customer" });
    expect(values(money)).toEqual({ [customer.publicId]: 80, "": 20 });
    expect(values(await report(service, { source: "sold_items", metric: { field: "quantity", agg: "sum" }, groupBy: "month", filters: [{ field: "item", value: wash.id }] }))).toEqual({ "2026-03": 5, "2026-04": 7 });
  });
});

describe("the catalog and filter options", () => {
  it("return only labels, kinds and values, never SQL", async () => {
    const { service } = await purchaseOrdersFile();

    const schema = await call(service, "reports.getReportSchema");
    expect(schema.sources.map((s: any) => s.key)).toEqual([
      "expenses",
      "customer_sales",
      "sold_items",
      "invoices",
      "repair_orders",
      "rental_agreements",
      "stock_movements",
      "register_closures",
    ]);
    expect(schema.chartTypes).toEqual(["bar", "line", "area", "pie", "table"]);
    const exp = schema.sources.find((s: any) => s.key === "expenses");
    expect(exp.metrics).toContainEqual({ field: "total_amount", label: "Amount", aggs: ["sum", "avg", "min", "max"], money: true });
    expect(exp.dimensions).toContainEqual({ field: "month", label: "Month", kind: "time" });
    expect(exp.dimensions).toContainEqual({ field: "kind", label: "Type", kind: "enum" });
    expect(exp.filters).toContainEqual({ field: "supplier", label: "Supplier", kind: "fk-supplier" });
    for (const source of schema.sources) {
      for (const entry of [...source.metrics, ...source.dimensions, ...source.filters]) {
        expect(Object.keys(entry).sort()).toEqual(Object.keys(entry).length === 4 ? ["aggs", "field", "label", "money"] : ["field", "kind", "label"]);
      }
    }
    expect(JSON.stringify(schema)).not.toMatch(/json_extract|strftime|SELECT|coalesce|purchase_order_items|_amount\)|cancelled_at/i);
    // The window shows every label through t(), so each must be an English key.
    const labels = schema.sources.flatMap((source: any) => [source, ...source.metrics, ...source.dimensions, ...source.filters]).map((entry: any) => entry.label);
    expect(labels.filter((label: string) => !(label in en))).toEqual([]);

    const status = await call(service, "reports.getFilterOptions", { source: "expenses", field: "status" });
    expect(status).toEqual({ options: [{ value: "draft", label: "Draft" }, { value: "received", label: "Received" }] });
    const suppliers = await call(service, "reports.getFilterOptions", { source: "expenses", field: "supplier" });
    expect(suppliers).toEqual({
      options: [
        { value: "SUP-AAAA1111", label: "Acme Ltd" },
        { value: "SUP-BBBB2222", label: "Beta Co" },
      ],
    });
  });
});

describe("saved reports", () => {
  const config = { source: "expenses", metric: { field: "total_amount", agg: "sum" }, groupBy: "supplier", chartType: "bar" };
  const save = (service: LocalService, args: Record<string, unknown>) => call(service, "reports.saveReport", args);

  it("list, get, save and delete through dispatch, with soft delete and no History entry", async () => {
    const { service, path } = await freshBusinessFile();

    const saved = await save(service, { name: "Spend by supplier", config, clientMutationId: "rpt-c1" });
    expect(saved).toMatchObject({ publicId: expect.stringMatching(/^RPT-/), name: "Spend by supplier", config, version: 1 });
    expect(await call(service, "reports.listReports")).toEqual([saved]);

    const renamed = await save(service, { id: saved.publicId, expectedVersion: saved.version, name: "Renamed", config: { ...config, chartType: "pie" }, clientMutationId: "rpt-c2" });
    expect(renamed).toMatchObject({ publicId: saved.publicId, name: "Renamed", config: { chartType: "pie" }, version: 2 });
    expect(await call(service, "reports.getReport", { id: saved.publicId })).toEqual(renamed);

    expect(await call(service, "reports.deleteReport", { id: saved.publicId, clientMutationId: "rpt-d1" })).toEqual({ success: true });
    expect(await call(service, "reports.listReports")).toEqual([]);
    expect(await call(service, "reports.getReport", { id: saved.publicId })).toBeNull();

    const db = await inspect(path);
    expect(db.all("SELECT public_id, name, deleted_at IS NOT NULL AS deleted FROM saved_reports")).toEqual([
      { public_id: saved.publicId, name: "Renamed", deleted: 1 },
    ]);
    expect(db.all("SELECT count(*) AS n FROM activity_log")).toEqual([{ n: 0 }]);
  });

  it("returns the same saved report for a repeated client mutation id, with no duplicate row", async () => {
    const { service, path } = await freshBusinessFile();
    const args = { name: "Spend by supplier", config, clientMutationId: "rpt-c1" };

    const first = await save(service, args);
    const again = await save(service, args);

    expect(again).toEqual(first);
    expect((await inspect(path)).all("SELECT count(*) AS n FROM saved_reports")).toEqual([{ n: 1 }]);
    // The same id with other arguments is a different request, refused.
    await expect(save(service, { ...args, name: "changed" })).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(await call(service, "reports.listReports")).toEqual([first]);

    const deleted = await call(service, "reports.deleteReport", { id: first.publicId, clientMutationId: "rpt-d1" });
    expect(await call(service, "reports.deleteReport", { id: first.publicId, clientMutationId: "rpt-d1" })).toEqual(deleted);
  });

  it("refuses a definition that could not be run", async () => {
    const { service } = await freshBusinessFile();
    const bad = [
      { metric: { field: "weight", agg: "sum" } },
      { groupBy: "colour" },
      { filters: [{ field: "colour", value: "red" }] },
    ];
    for (const part of bad) {
      await expect(save(service, { name: "bad", config: { ...config, ...part }, clientMutationId: crypto.randomUUID() })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }
    expect(await call(service, "reports.listReports")).toEqual([]);
  });

  it("refuses a definition with an unknown source or missing parts, and a mutation without a client mutation id", async () => {
    const { service } = await freshBusinessFile();

    await expect(save(service, { name: "bad", config: { ...config, source: "nope" }, clientMutationId: "rpt-bad" })).rejects.toMatchObject({
      status: 400,
      message: "Unknown report source",
    });
    // A definition missing its measure, group or chart is refused before it is stored.
    await expect(save(service, { name: "partial", config: { source: "expenses" }, clientMutationId: "rpt-part" })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
    await expect(save(service, { name: "no id", config })).rejects.toMatchObject({ code: "MUTATION_IDENTITY_REQUIRED" });
    expect(await call(service, "reports.listReports")).toEqual([]);
  });
});
