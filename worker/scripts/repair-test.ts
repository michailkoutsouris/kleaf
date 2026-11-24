// Direct handler test for repair orders (completion + invoicing stock).
//   DATABASE_URL=... bun scripts/repair-test.ts
import { getDb } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { inventoryHandlers } from "../src/routes/inventory";
import { locationHandlers } from "../src/routes/locations";
import { repairOrderHandlers } from "../src/routes/repairOrders";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-ro", organizationId: `ro-org-${Date.now()}`, role: "owner",
  user: { id: "u-ro", email: "ro@test" },
};
const all = { ...customerHandlers, ...vehicleHandlers, ...catalogHandlers, ...inventoryHandlers, ...customerSaleHandlers, ...locationHandlers, ...repairOrderHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const stock = async (id: string) => (await call("inventory.getInventoryItem", { id })).currentStock;
const saleCount = async () => (await call("customerSales.listCustomerSales", {})).length;
const expectThrow = async (label: string, re: RegExp, fn: () => Promise<unknown>) => {
  let m = ""; try { await fn(); } catch (e: any) { m = e.message; }
  check(label, re.test(m), m || "(no throw)");
};

// seed
await call("locations.upsertLocation", { name: "Garage", type: "garage", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Owner", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const veh = await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "VW", model: "Golf", clientMutationId: "v1" });
const part = await call("inventory.upsertInventoryItem", { sku: "BRK", name: "Brake Pad", currentStock: 20, costPrice: 5, clientMutationId: "i1" });
const labor = await call("catalog.upsertCatalogItem", { customName: "Labor", defaultPrice: 50, vatRate: 24, unitLabel: "ώρα", manualTemplate: { categoryCode: "62", categoryLabel: "Service", templateName: "Labor" }, clientMutationId: "p-labor" });

// create RO: labor 1x50 + part 2x10, vat 24
const ro = await call("repairOrders.upsertRepairOrder", {
  vehicleId: veh.id, customerId: cust.publicId, status: "in_progress",
  serialNumber: "WARR-001", isWarrantyWork: true,
  items: [
    { lineType: "labor", productServiceId: labor.id, quantity: 1, unitPrice: 50, vatRate: 24 },
    { lineType: "part", inventoryItemId: part.id, quantity: 2, unitPrice: 10, vatRate: 24 },
  ],
  clientMutationId: "ro1", syncId: "ROR-AAAA1111",
});
check("RO id", /^ROR-/.test(ro.id));
check("RO carries warranty fields", ro.serialNumber === "WARR-001" && ro.isWarrantyWork === true);
check("RO 2 items", ro.items.length === 2);
check("subtotal 70", ro.subtotalAmount === 70, String(ro.subtotalAmount));
check("vat 16.8", ro.vatAmount === 16.8, String(ro.vatAmount));
check("total 86.8", ro.totalAmount === 86.8, String(ro.totalAmount));
check("part not yet consumed", ro.items.find((i: any) => i.lineType === "part")?.consumedFromStock === false);

// complete -> consume part stock (20 - 2 = 18)
const done = await call("repairOrders.completeRepairOrder", { id: ro.id, clientMutationId: "ro-complete" });
check("status completed", done.status === "completed");
check("part stock 18 after complete", (await stock(part.id)) === 18, String(await stock(part.id)));
check("part consumedFromStock", done.items.find((i: any) => i.lineType === "part")?.consumedFromStock === true);

// complete idempotent (no double consume)
await call("repairOrders.completeRepairOrder", { id: ro.id, clientMutationId: "ro-complete2" });
check("complete idempotent (stock still 18)", (await stock(part.id)) === 18, String(await stock(part.id)));

// invoice (already completed -> no re-consume), creates sale
const inv = await call("repairOrders.invoiceRepairOrder", { id: ro.id, paymentMethod: "cash", clientMutationId: "ro-inv" });
check("status invoiced", inv.status === "invoiced");
check("RO linked to sale", /^SAL-/.test(inv.customerSalePublicId ?? ""));
check("invoice no re-consume (stock 18)", (await stock(part.id)) === 18, String(await stock(part.id)));
check("sale created (1)", (await saleCount()) === 1);
const sale = (await call("customerSales.listCustomerSales", {})).find((s: any) => s.id === inv.customerSalePublicId);
check("sale amount 70 (net lineTotals)", sale?.amount === 70, String(sale?.amount));

// invoice idempotent (no second sale)
await call("repairOrders.invoiceRepairOrder", { id: ro.id, paymentMethod: "cash", clientMutationId: "ro-inv2" });
check("invoice idempotent (still 1 sale)", (await saleCount()) === 1);

// invoiced RO is locked
await expectThrow("invoiced edit blocked", /cannot be edited/, () =>
  call("repairOrders.upsertRepairOrder", { id: ro.id, vehicleId: veh.id, status: "in_progress", items: [], clientMutationId: "ro-edit" }));
await expectThrow("invoiced delete blocked", /cannot be deleted/, () =>
  call("repairOrders.deleteRepairOrder", { id: ro.id, clientMutationId: "ro-del" }));

// second RO: invoice directly (not completed) -> consumes stock then creates sale
const ro2 = await call("repairOrders.upsertRepairOrder", {
  vehicleId: veh.id, customerId: cust.publicId, status: "in_progress",
  items: [{ lineType: "part", inventoryItemId: part.id, quantity: 3, unitPrice: 10, vatRate: 24 }],
  clientMutationId: "ro2",
});
await call("repairOrders.invoiceRepairOrder", { id: ro2.id, paymentMethod: "card", clientMutationId: "ro2-inv" });
check("invoice-without-complete consumed (stock 15)", (await stock(part.id)) === 15, String(await stock(part.id)));
check("two sales now", (await saleCount()) === 2);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
