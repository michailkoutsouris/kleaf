// Direct handler test for pageData projections (Core/Dashboard/Reports/etc.).
//   DATABASE_URL=... bun scripts/pagedata-test.ts
import { getDb } from "../src/db/client";
import { bookingHandlers } from "../src/routes/bookings";
import { catalogHandlers } from "../src/routes/catalog";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { inventoryHandlers } from "../src/routes/inventory";
import { pageDataHandlers } from "../src/routes/pageData";
import { purchaseOrderHandlers } from "../src/routes/purchaseOrders";
import { registerClosureHandlers } from "../src/routes/registerClosures";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-pd", organizationId: `pd-org-${Date.now()}`, role: "owner",
  user: { id: "u-pd", email: "pd@test" },
};
const all = {
  ...pageDataHandlers, ...inventoryHandlers, ...purchaseOrderHandlers, ...registerClosureHandlers,
  ...customerHandlers, ...customerSaleHandlers, ...catalogHandlers, ...vehicleHandlers, ...bookingHandlers,
};
const call = (name: string, args: Record<string, unknown> = {}): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── seed ──────────────────────────────────────────────────────────────────
const sup = await call("inventory.upsertInventorySupplier", { name: "Acme", clientMutationId: "sup1" });
const item = await call("inventory.upsertInventoryItem", { sku: "WID", name: "Widget", currentStock: 10, costPrice: 5, clientMutationId: "i1" });
await call("purchaseOrders.upsertPurchaseOrder", { supplierId: sup.id, status: "ordered", items: [{ itemId: item.id, quantityOrdered: 5, unitPrice: 10, taxRate: 24 }], clientMutationId: "po1" });
await call("registerClosures.upsertRegisterClosure", { id: "RCL-PD000001", date: "2026-07-15", openingCash: 100, cashSales: 30, cardSales: 50, totalSales: 80, closingCash: 130, clientMutationId: "rc1", syncId: "RCL-PD000001" });
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Jane", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const svc = await call("catalog.upsertCatalogItem", { customName: "Consulting", defaultPrice: 200, vatRate: 24, manualTemplate: { categoryCode: "62", categoryLabel: "Service", templateName: "Consulting" }, clientMutationId: "p1" });
await call("customerSales.upsertCustomerSale", { customerId: cust.publicId, date: "2026-07-15", paymentMethod: "cash", items: [{ catalogItemId: svc.id, quantity: 1, unitPrice: 200 }], clientMutationId: "s1" });
await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "VW", model: "Golf", clientMutationId: "v1" });
await call("bookings.upsertBooking", { platform: "airbnb", guestName: "Guest", guestEmail: "g@x.com", checkInDate: "2026-08-01", checkOutDate: "2026-08-03", numNights: 2, numGuests: 1, totalPrice: 200, environmentTax: 4, bookingDate: "2026-07-01", clientMutationId: "bk1" });

// ── Core ──────────────────────────────────────────────────────────────────
const core = await call("pageData.getCorePageData");
check("core suppliers 1", core.suppliers.length === 1, String(core.suppliers.length));
check("core bills 1 (the PO)", core.bills.length === 1, String(core.bills.length));
check("core bill linked to supplier", core.bills[0]?.supplierId === sup.id);
check("core bill amount > 0", Number(core.bills[0]?.amount) > 0);
check("core sales from closures", core.sales.length === 1);
check("core metrics supplierCount 1", core.metrics.suppliersTab.supplierCount === 1);
check("core metrics billCount 1", core.metrics.billsTab.billCount === 1);

// ── Dashboard ─────────────────────────────────────────────────────────────
const dash = await call("pageData.getDashboardPageData");
check("dashboard totalBills 1", dash.metrics.totalBills === 1);
check("dashboard allTimeIncome 80", dash.metrics.allTimeIncome === 80, String(dash.metrics.allTimeIncome));
check("dashboard unpaidAmount > 0", dash.metrics.unpaidAmount > 0);

// ── Reports ───────────────────────────────────────────────────────────────
const reports = await call("pageData.getReportsPageData");
check("reports customers 1", reports.customers.length === 1);
check("reports customer snake_case id", reports.customers[0]?.id === cust.publicId);
check("reports metrics totalTransactions 1", reports.metrics.totalTransactions === 1);
check("reports revenue 200", reports.metrics.totalRevenue === 200, String(reports.metrics.totalRevenue));

// ── Register closure ──────────────────────────────────────────────────────
const rc = await call("pageData.getRegisterClosurePageData");
check("register closures 1", rc.closures.length === 1);
check("register metrics declared 80", rc.metrics.totalDeclaredSales === 80, String(rc.metrics.totalDeclaredSales));

// ── Products & services ───────────────────────────────────────────────────
const ps = await call("pageData.getProductsServicesPageData", {});
check("products catalog >= 1", ps.catalog.length >= 1);
check("products metrics catalogCount >= 1", ps.metrics.catalogCount >= 1);

// ── Procurement ───────────────────────────────────────────────────────────
const proc = await call("pageData.getProcurementPageData", {});
check("procurement suppliers >= 1", proc.suppliers.length >= 1);
check("procurement orders >= 1", proc.orders.length >= 1);
check("procurement no inventory by default", proc.inventoryItems.length === 0);
const proc2 = await call("pageData.getProcurementPageData", { includeInventoryItems: true });
check("procurement with inventory", proc2.inventoryItems.length >= 1);

// ── Vehicles ──────────────────────────────────────────────────────────────
const veh = await call("pageData.getVehiclesPageData");
check("vehicles total 1", veh.metrics.totalVehicles === 1);
check("vehicles dealerStock 1", veh.metrics.dealerStock === 1);

// ── Accommodation ─────────────────────────────────────────────────────────
const acc = await call("pageData.getAccommodationPageData");
check("accommodation bookings 1", acc.metrics.totalBookings === 1);
check("accommodation confirmed 1", acc.metrics.confirmedBookings === 1);

// ── Customer service ──────────────────────────────────────────────────────
const cs = await call("pageData.getCustomerServicePageData");
check("customer service stats total 1", cs.stats.total_customers === 1, String(cs.stats?.total_customers));
check("customer service metric totalCustomers 1", cs.metrics.totalCustomers === 1);

// ── empty projections ─────────────────────────────────────────────────────
const inv = await call("pageData.getInventoryPageData");
check("inventory page empty items", Array.isArray(inv.items) && inv.items.length === 0 && inv.metrics.totalItems === 0);
const per = await call("pageData.getPersonnelPageData");
check("personnel page empty", per.personnel.length === 0 && per.metrics.totalPersonnel === 0);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
