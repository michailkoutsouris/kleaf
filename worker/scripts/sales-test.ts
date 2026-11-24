// Direct handler test: customer sales + stock consumption + register closures.
//   DATABASE_URL=... bun scripts/sales-test.ts
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { productsServices } from "../src/db/schema";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { inventoryHandlers } from "../src/routes/inventory";
import { productCatalogLinkHandlers } from "../src/routes/productCatalogLinks";
import { registerClosureHandlers } from "../src/routes/registerClosures";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-sale", organizationId: `sale-org-${Date.now()}`, role: "owner",
  user: { id: "u-sale", email: "sale@test" },
};
const all = {
  ...inventoryHandlers, ...catalogHandlers, ...productCatalogLinkHandlers,
  ...customerHandlers, ...customerSaleHandlers, ...registerClosureHandlers,
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const stock = async (id: string) => (await call("inventory.getInventoryItem", { id })).currentStock;
const purchases = async (id: string) => (await call("customers.getCustomer", { id })).totalPurchases;
const expectThrow = async (label: string, re: RegExp, fn: () => Promise<unknown>) => {
  let m = ""; try { await fn(); } catch (e: any) { m = e.message; }
  check(label, re.test(m), m || "(no throw)");
};

// seed
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Alice", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const steel = await call("inventory.upsertInventoryItem", { sku: "STEEL", name: "Steel", currentStock: 100, costPrice: 2, clientMutationId: "i1" });
// made-in-house product consuming 2 Steel each
const mih = await call("catalog.upsertCatalogItem", { customName: "Widget", defaultPrice: 10, vatRate: 24, unitLabel: "τεμ.", isMadeInHouse: true, manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Widget" }, clientMutationId: "p-mih" });
await call("productComponents.upsertProductComponent", { productId: mih.id, inventoryItemId: steel.id, quantityRequired: 2, clientMutationId: "pc1" });
// service product (cat 62) -> no stock
const svc = await call("catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 50, vatRate: 24, unitLabel: "ώρα", manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Consulting" }, clientMutationId: "p-svc" });
check("svc is service", svc.itemType === "service");

// sale 1: 3x Widget -> consume 6 Steel; customer +30
await call("customerSales.upsertCustomerSale", {
  id: "SAL-AAAA1111", customerId: cust.publicId, date: "2026-02-01", paymentMethod: "cash",
  items: [{ id: "SLI-AAAA1111", catalogItemId: mih.id, quantity: 3, unitPrice: 10 }],
  clientMutationId: "sale1", syncId: "SAL-AAAA1111",
});
check("MIH consumed 6 (steel 94)", (await stock(steel.id)) === 94, String(await stock(steel.id)));
check("customer purchases 30", (await purchases(cust.publicId)) === 30, String(await purchases(cust.publicId)));
const list1 = await call("customerSales.listCustomerSales", {});
check("sale listed amount 30", list1.some((s: any) => s.id === "SAL-AAAA1111" && s.amount === 30));

// idempotent
await call("customerSales.upsertCustomerSale", {
  id: "SAL-AAAA1111", customerId: cust.publicId, date: "2026-02-01", paymentMethod: "cash",
  items: [{ id: "SLI-AAAA1111", catalogItemId: mih.id, quantity: 999, unitPrice: 10 }],
  clientMutationId: "sale1", syncId: "SAL-AAAA1111",
});
check("idempotent (steel still 94)", (await stock(steel.id)) === 94, String(await stock(steel.id)));

// insufficient stock
await expectThrow("insufficient stock blocked", /Insufficient stock/, () =>
  call("customerSales.upsertCustomerSale", {
    customerId: cust.publicId, date: "2026-02-02", paymentMethod: "cash",
    items: [{ catalogItemId: mih.id, quantity: 1000, unitPrice: 10 }], clientMutationId: "sale-bad",
  }));

// update sale1: 3 -> 5 Widgets (reverse 6, consume 10 -> steel 90); amount 30 -> 50
await call("customerSales.upsertCustomerSale", {
  id: "SAL-AAAA1111", customerId: cust.publicId, date: "2026-02-01", paymentMethod: "cash",
  items: [{ id: "SLI-AAAA1111", catalogItemId: mih.id, quantity: 5, unitPrice: 10 }],
  clientMutationId: "sale1-upd", syncId: "SAL-AAAA1111",
});
check("update reversed+reapplied (steel 90)", (await stock(steel.id)) === 90, String(await stock(steel.id)));
check("customer purchases 50", (await purchases(cust.publicId)) === 50, String(await purchases(cust.publicId)));

// service sale (no customer, no stock)
await call("customerSales.upsertCustomerSale", {
  id: "SAL-BBBB2222", date: "2026-02-03", paymentMethod: "card",
  items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 50 }],
  clientMutationId: "sale-svc", syncId: "SAL-BBBB2222",
});
check("service sale no stock change (steel 90)", (await stock(steel.id)) === 90, String(await stock(steel.id)));

// delete sale1 -> reverse (steel 100), customer back to 0
await call("customerSales.deleteCustomerSale", { id: "SAL-AAAA1111", clientMutationId: "sale1-del" });
check("delete reversed stock (steel 100)", (await stock(steel.id)) === 100, String(await stock(steel.id)));
check("customer purchases 0 after delete", (await purchases(cust.publicId)) === 0, String(await purchases(cust.publicId)));

// bundle consumption: parent bundle (flip itemType) containing the MIH child qty 2
const bundle = await call("catalog.upsertCatalogItem", { customName: "Combo", defaultPrice: 99, vatRate: 24, unitLabel: "τεμ.", manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Combo" }, clientMutationId: "p-bundle" });
await db.update(productsServices).set({ itemType: "bundle" }).where(eq(productsServices.publicId, bundle.id));
await call("productBundles.upsertBundleComponent", { productId: bundle.id, childProductId: mih.id, quantityRequired: 2, clientMutationId: "bl1" });
// sell 1 bundle -> child qty 2 -> each consumes 2 Steel -> 4 Steel (100 -> 96)
await call("customerSales.upsertCustomerSale", {
  id: "SAL-CCCC3333", date: "2026-02-04", paymentMethod: "cash",
  items: [{ catalogItemId: bundle.id, quantity: 1, unitPrice: 99 }],
  clientMutationId: "sale-bundle", syncId: "SAL-CCCC3333",
});
check("bundle consumed 4 (steel 96)", (await stock(steel.id)) === 96, String(await stock(steel.id)));
await call("customerSales.deleteCustomerSale", { id: "SAL-CCCC3333", clientMutationId: "sale-bundle-del" });
check("bundle delete reversed (steel 100)", (await stock(steel.id)) === 100, String(await stock(steel.id)));

// register closures
const rc = await call("registerClosures.upsertRegisterClosure", {
  id: "RCL-AAAA1111", date: "2026-02-03", openingCash: 100, cashSales: 0, cardSales: 50, totalSales: 50, closingCash: 100,
  clientMutationId: "rc1", syncId: "RCL-AAAA1111",
});
check("register closure created", rc.success === true);
await expectThrow("duplicate-date blocked", /already exists for this date/, () =>
  call("registerClosures.upsertRegisterClosure", { date: "2026-02-03", cashSales: 0, cardSales: 0, totalSales: 0, closingCash: 0, clientMutationId: "rc-dup" }));
const rcList = await call("registerClosures.listRegisterClosures", {});
check("closure listed", rcList.items.some((c: any) => c.id === "RCL-AAAA1111"));
check("closure has expected card sales 50", rcList.items.find((c: any) => c.id === "RCL-AAAA1111")?.expectedCardSales === 50);
check("register closure delete", (await call("registerClosures.deleteRegisterClosure", { id: "RCL-AAAA1111", clientMutationId: "rc-del" })).success === true);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
