// Direct handler test for vehicle sales listings + rental agreements.
//   DATABASE_URL=... bun scripts/listings-rentals-test.ts
import { getDb } from "../src/db/client";
import { customerHandlers } from "../src/routes/customers";
import { customerSaleHandlers } from "../src/routes/customerSales";
import { rentalAgreementHandlers } from "../src/routes/rentalAgreements";
import { vehicleHandlers } from "../src/routes/vehicles";
import { vehicleSalesListingHandlers } from "../src/routes/vehicleSalesListings";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-vsl", organizationId: `vsl-org-${Date.now()}`, role: "owner",
  user: { id: "u-vsl", email: "vsl@test" },
};
const all = { ...customerHandlers, ...vehicleHandlers, ...customerSaleHandlers, ...vehicleSalesListingHandlers, ...rentalAgreementHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const saleCount = async () => (await call("customerSales.listCustomerSales", {})).length;
const expectThrow = async (label: string, re: RegExp, fn: () => Promise<unknown>) => {
  let m = ""; try { await fn(); } catch (e: any) { m = e.message; }
  check(label, re.test(m), m || "(no throw)");
};

// seed
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Buyer", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const dealerVeh = await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Audi", model: "A4", year: 2021, vin: "WAU123", clientMutationId: "v1" });
const fleetVeh = await call("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", clientMutationId: "v2" });

// ── vehicle sales listings ────────────────────────────────────────────────
const listing = await call("vehicleSalesListings.upsertVehicleSalesListing", {
  vehicleId: dealerVeh.id, listingStatus: "available", askingPrice: 15000, minimumPrice: 13000, clientMutationId: "l1",
});
check("listing VSL id", /^VSL-/.test(listing.id));
check("listing available", listing.listingStatus === "available");
check("listing listedAt set", !!listing.listedAt);
check("listing get", (await call("vehicleSalesListings.getVehicleSalesListing", { id: listing.id }))?.id === listing.id);
check("listing list 1", (await call("vehicleSalesListings.listVehicleSalesListings", {})).length === 1);
const lst = await call("vehicleSalesListings.updateVehicleSalesListingStatus", { id: listing.id, listingStatus: "reserved", clientMutationId: "l-st" });
check("listing reserved", lst.listingStatus === "reserved");
await expectThrow("listing requires dealer stock", /dealer-stock/, () =>
  call("vehicleSalesListings.upsertVehicleSalesListing", { vehicleId: fleetVeh.id, listingStatus: "available", clientMutationId: "l-bad" }));

const sold = await call("vehicleSalesListings.markVehicleSalesListingSold", {
  id: listing.id, soldToCustomerId: cust.publicId, soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer", clientMutationId: "l-sold",
});
check("listing sold", sold.listingStatus === "sold");
check("listing sold price", sold.soldPrice === 14000);
check("listing linked to sale", /^SAL-/.test(sold.customerSalePublicId ?? ""));
check("listing sold to customer", sold.soldToCustomerPublicId === cust.publicId);
check("sale created (1)", (await saleCount()) === 1);
const saleA = (await call("customerSales.listCustomerSales", {})).find((s: any) => s.id === sold.customerSalePublicId);
check("vehicle-sale amount 14000", saleA?.amount === 14000, String(saleA?.amount));
const flipped = await call("vehicles.getVehicle", { id: dealerVeh.id });
check("vehicle ownership flipped to customer", flipped.ownership === "customer" && flipped.customerPublicId === cust.publicId);
await call("vehicleSalesListings.markVehicleSalesListingSold", { id: listing.id, soldToCustomerId: cust.publicId, soldPrice: 14000, soldAt: "2026-06-10", paymentMethod: "transfer", clientMutationId: "l-sold2" });
check("mark-sold idempotent (still 1 sale)", (await saleCount()) === 1);
await expectThrow("sold listing delete blocked", /Sold listings cannot be deleted/, () =>
  call("vehicleSalesListings.deleteVehicleSalesListing", { id: listing.id, clientMutationId: "l-del" }));

// ── rental agreements ─────────────────────────────────────────────────────
const rental = await call("rentalAgreements.upsertRentalAgreement", {
  vehicleId: fleetVeh.id, customerId: cust.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04",
  dailyRate: 50, paymentStatus: "unpaid", agreementStatus: "reserved", clientMutationId: "r1",
});
check("rental RNT id", /^RNT-/.test(rental.id));
check("rental total 150 (3 days x 50)", rental.totalAmount === 150, String(rental.totalAmount));
check("rental reserved", rental.agreementStatus === "reserved");
await expectThrow("rental requires fleet vehicle", /rental-fleet/, () =>
  call("rentalAgreements.upsertRentalAgreement", { vehicleId: dealerVeh.id, customerId: cust.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, paymentStatus: "unpaid", agreementStatus: "reserved", clientMutationId: "r-bad" }));
const ract = await call("rentalAgreements.updateRentalAgreementStatus", { id: rental.id, agreementStatus: "active", clientMutationId: "r-st" });
check("rental active", ract.agreementStatus === "active");

const closed = await call("rentalAgreements.closeRentalAgreement", {
  id: rental.id, actualReturnAt: "2026-06-05", returnMileage: 12345, finalAmount: 200, paymentMethod: "card", clientMutationId: "r-close",
});
check("rental completed", closed.agreementStatus === "completed");
check("rental paid", closed.paymentStatus === "paid");
check("rental final amount 200", closed.totalAmount === 200, String(closed.totalAmount));
check("rental linked to sale", /^SAL-/.test(closed.customerSalePublicId ?? ""));
check("two sales now", (await saleCount()) === 2);
const saleB = (await call("customerSales.listCustomerSales", {})).find((s: any) => s.id === closed.customerSalePublicId);
check("rental-sale amount 200", saleB?.amount === 200, String(saleB?.amount));
const remileaged = await call("vehicles.getVehicle", { id: fleetVeh.id });
check("vehicle mileage updated 12345", remileaged.mileage === 12345, String(remileaged.mileage));
await call("rentalAgreements.closeRentalAgreement", { id: rental.id, actualReturnAt: "2026-06-05", paymentMethod: "card", clientMutationId: "r-close2" });
check("close idempotent (still 2 sales)", (await saleCount()) === 2);
await expectThrow("completed rental edit blocked", /Completed rentals cannot be edited/, () =>
  call("rentalAgreements.upsertRentalAgreement", { id: rental.id, vehicleId: fleetVeh.id, customerId: cust.publicId, pickupAt: "2026-06-01", expectedReturnAt: "2026-06-04", dailyRate: 50, paymentStatus: "paid", agreementStatus: "active", clientMutationId: "r-edit" }));
await expectThrow("completed rental delete blocked", /Completed rentals cannot be deleted/, () =>
  call("rentalAgreements.deleteRentalAgreement", { id: rental.id, clientMutationId: "r-del" }));

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
