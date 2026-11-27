// Direct handler test for the rental agreements' automatic entries in the
// web-era client registry, still on Postgres: they join the parity run with
// "Rentals and vehicle sales listings on SQLite", as vehicle check-in log
// entries. The registry's other checks run on the business file
// (tests/local/check-in-log.test.ts); its submission checks are gone with it.
//   DATABASE_URL=... bun scripts/client-registry-test.ts
import { getDb, getSql } from "../src/db/client";
import { customerHandlers } from "../src/routes/customers";
import { locationHandlers } from "../src/routes/locations";
import { rentalAgreementHandlers } from "../src/routes/rentalAgreements";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const sql = getSql(env);
const orgId = `crg-org-${Date.now()}`;
const session = { userId: "u-crg", organizationId: orgId, role: "owner", user: { id: "u-crg", email: "crg@test" } };
const all = { ...customerHandlers, ...vehicleHandlers, ...rentalAgreementHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const entries = async () =>
  sql`SELECT related_public_id AS "relatedPublicId", entry_type AS "entryType", vehicle_plate AS "vehiclePlate", entered_at AS "enteredAt", exited_at::float8 AS "exitedAt" FROM client_registry_entries WHERE organization_id = ${orgId} AND deleted_at IS NULL`;

// seed
await call("locations.upsertLocation", { name: "Garage", type: "garage", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Nikos", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const fleet = await call("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678", clientMutationId: "v2" });

// ── auto-entry from rental + close ──
const rental = await call("rentalAgreements.upsertRentalAgreement", {
  vehicleId: fleet.publicId, customerId: cust.publicId,
  pickupAt: "2026-07-10", expectedReturnAt: "2026-07-12", dailyRate: 30, clientMutationId: "r1",
});
const created = await entries();
const rentalEntry = created.find((e: any) => e.relatedPublicId === rental.publicId);
check("rental create → auto entry (type rental)", rentalEntry?.entryType === "rental" && rentalEntry?.vehiclePlate === "KHO-5678");
await call("rentalAgreements.closeRentalAgreement", { id: rental.publicId, actualReturnAt: "2026-07-12", paymentMethod: "card", clientMutationId: "r1-close" });
const list = await entries();
check("rental close → exit recorded", typeof list.find((e: any) => e.relatedPublicId === rental.publicId)?.exitedAt === "number");

// ── cleanup ──
await sql`DELETE FROM client_registry_entries WHERE organization_id = ${orgId}`;
await sql`DELETE FROM rental_agreements WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sale_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM vehicles WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
