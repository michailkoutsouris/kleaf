// Direct handler test for the vehicle-sale and rental invoice creators, still
// on Postgres: its checks join the parity run with "Rentals and vehicle sales
// listings on SQLite". Invoices of customer sales and repair orders run on the
// business file (tests/local/invoices.test.ts, tests/local/repair-orders.test.ts).
//   DATABASE_URL=... bun scripts/invoice-creators-test.ts
import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { invoices } from "../src/db/schema";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { invoicePostgresHandlers } from "../src/routes/invoicesPostgres";
import { locationHandlers } from "../src/routes/locations";
import { rentalAgreementHandlers } from "../src/routes/rentalAgreements";
import { vehicleHandlers } from "../src/routes/vehicles";
import { vehicleSalesListingHandlers } from "../src/routes/vehicleSalesListings";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-inv", organizationId: `invc-org-${Date.now()}`, role: "owner",
  user: { id: "u-inv", email: "invc@test" },
};
const all = { ...customerHandlers, ...vehicleHandlers, ...customerSaleHandlers, ...vehicleSalesListingHandlers, ...rentalAgreementHandlers, ...invoicePostgresHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const invCount = async () =>
  (await db.select().from(invoices).where(and(eq(invoices.organizationId, session.organizationId), isNull(invoices.deletedAt)))).length;
const saleCount = async () => (await call("customerSales.listCustomerSales", {})).length;

// seed (single location → auto-inherited by vehicle/item/catalog creates)
await call("locations.upsertLocation", { name: "Test HQ", type: "garage", clientMutationId: "l-seed" });
const cust = await call("customers.upsertCustomer", { customerType: "business", fullName: "Acme Ltd", companyName: "Acme Ltd", taxId: "123456789", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const dealerVeh = await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021, vin: "WAU9", licensePlate: "ABC-123", clientMutationId: "vd" });
const fleetVeh = await call("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", clientMutationId: "vf" });
// ── vehicle sale invoice ──────────────────────────────────────────────────
const listing = await call("vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: dealerVeh.id, listingStatus: "available", askingPrice: 15000, clientMutationId: "vsl1" });
const vsInv = await call("invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: cust.publicId, soldPrice: 14000, soldAt: "2026-06-10", clientMutationId: "vsinv1" });
check("VS invoice kind", vsInv.documentKind === "vehicle_sales_invoice");
check("VS invoice gross 14000", vsInv.totals?.grossAmount === 14000, String(vsInv.totals?.grossAmount));
check("listing now sold", (await call("vehicleSalesListings.getVehicleSalesListing", { id: listing.id })).listingStatus === "sold");
check("dealer vehicle flipped", (await call("vehicles.getVehicle", { id: dealerVeh.id })).ownership === "customer");
check("VS sale created (1 total)", (await saleCount()) === 1);
const vsInv2 = await call("invoices.createVehicleSaleInvoice", { id: listing.id, soldToCustomerId: cust.publicId, soldPrice: 14000, clientMutationId: "vsinv2" });
check("VS invoice idempotent", vsInv2.id === vsInv.id && (await invCount()) === 1 && (await saleCount()) === 1);

// ── rental invoice ────────────────────────────────────────────────────────
const rental = await call("rentalAgreements.upsertRentalAgreement", { vehicleId: fleetVeh.id, customerId: cust.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, paymentStatus: "unpaid", agreementStatus: "active", clientMutationId: "rnt1" });
const rnInv = await call("invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05", returnMileage: 9000, finalAmount: 300, clientMutationId: "rninv1" });
check("rental invoice kind", rnInv.documentKind === "rental_invoice");
check("rental invoice gross 300", rnInv.totals?.grossAmount === 300, String(rnInv.totals?.grossAmount));
check("rental line qty 4 days", rnInv.lineItems?.[0]?.quantity === 4, String(rnInv.lineItems?.[0]?.quantity));
check("rental now completed", (await call("rentalAgreements.getRentalAgreement", { id: rental.id })).agreementStatus === "completed");
check("fleet vehicle mileage 9000", (await call("vehicles.getVehicle", { id: fleetVeh.id })).mileage === 9000);
check("rental sale created (2 total)", (await saleCount()) === 2);
const rnInv2 = await call("invoices.createVehicleRentalInvoice", { id: rental.id, actualReturnAt: "2026-06-05", finalAmount: 300, clientMutationId: "rninv2" });
check("rental invoice idempotent", rnInv2.id === rnInv.id && (await invCount()) === 2 && (await saleCount()) === 2);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
