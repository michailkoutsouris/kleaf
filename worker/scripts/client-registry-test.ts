// Direct handler test for the ψηφιακό πελατολόγιο (client registry, P5).
//   DATABASE_URL=... bun scripts/client-registry-test.ts
import { getDb, getSql } from "../src/db/client";
import { clientRegistryHandlers } from "../src/routes/clientRegistry";
import { customerHandlers } from "../src/routes/customers";
import { locationHandlers } from "../src/routes/locations";
import { rentalAgreementHandlers } from "../src/routes/rentalAgreements";
import { repairOrderHandlers } from "../src/routes/repairOrders";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = {
  DATABASE_URL: process.env.DATABASE_URL,
  MYDATA_ENABLED: "true",
  MYDATA_MOCK: "true",
} as Env;
const db = getDb(env);
const sql = getSql(env);
const orgId = `crg-org-${Date.now()}`;
const session = { userId: "u-crg", organizationId: orgId, role: "owner", user: { id: "u-crg", email: "crg@test" } };
const all = { ...clientRegistryHandlers, ...customerHandlers, ...vehicleHandlers, ...repairOrderHandlers, ...rentalAgreementHandlers, ...locationHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const entries = async () => call("clientRegistry.listEntries", {});

// seed
await call("locations.upsertLocation", { name: "Garage", type: "garage", clientMutationId: "l1" });
const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Nikos", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });
const veh = await call("vehicles.upsertVehicle", { ownership: "customer", make: "VW", model: "Golf", licensePlate: "abx-1234", customerId: cust.publicId, clientMutationId: "v1" });
const fleet = await call("vehicles.upsertVehicle", { ownership: "rental_fleet", make: "Fiat", model: "500", licensePlate: "KHO-5678", clientMutationId: "v2" });

// ── manual entry ──
const manual = await call("clientRegistry.registerEntry", { vehiclePlate: "zzz-9999", entryType: "wash", notes: "walk-in", clientMutationId: "m1" });
check("manual entry CRE id", /^CRE-/.test(manual.id));
check("plate normalized uppercase", manual.vehiclePlate === "ZZZ-9999");
check("open (no exit)", manual.exitedAt == null);
const manualReplay = await call("clientRegistry.registerEntry", { vehiclePlate: "zzz-9999", entryType: "wash", clientMutationId: "m1" });
check("manual entry idempotent", manualReplay.id === manual.id);

// ── auto-entry from repair order create ──
const ro = await call("repairOrders.upsertRepairOrder", { vehicleId: veh.publicId, status: "in_progress", items: [], clientMutationId: "ro1" });
let list = await entries();
const roEntry = list.find((e: any) => e.relatedPublicId === ro.publicId);
check("RO create → auto entry", Boolean(roEntry));
check("auto entry: plate + type + customer", roEntry?.vehiclePlate === "ABX-1234" && roEntry?.entryType === "service" && roEntry?.customerPublicId === cust.publicId);
check("auto entry open", roEntry?.exitedAt == null);

// RO update must NOT create a second entry
await call("repairOrders.upsertRepairOrder", { id: ro.publicId, vehicleId: veh.publicId, status: "in_progress", items: [], clientMutationId: "ro1b" });
list = await entries();
check("RO update → no duplicate entry", list.filter((e: any) => e.relatedPublicId === ro.publicId).length === 1);

// ── RO completion closes the entry ──
await call("repairOrders.completeRepairOrder", { id: ro.publicId, clientMutationId: "ro-done" });
list = await entries();
check("RO complete → exit recorded", typeof list.find((e: any) => e.relatedPublicId === ro.publicId)?.exitedAt === "number");

// ── auto-entry from rental + close ──
const rental = await call("rentalAgreements.upsertRentalAgreement", {
  vehicleId: fleet.publicId, customerId: cust.publicId,
  pickupAt: "2026-07-10", expectedReturnAt: "2026-07-12", dailyRate: 30, clientMutationId: "r1",
});
list = await entries();
const rentalEntry = list.find((e: any) => e.relatedPublicId === rental.publicId);
check("rental create → auto entry (type rental)", rentalEntry?.entryType === "rental" && rentalEntry?.vehiclePlate === "KHO-5678");
await call("rentalAgreements.closeRentalAgreement", { id: rental.publicId, actualReturnAt: "2026-07-12", paymentMethod: "card", clientMutationId: "r1-close" });
list = await entries();
check("rental close → exit recorded", typeof list.find((e: any) => e.relatedPublicId === rental.publicId)?.exitedAt === "number");

// ── manual exit + idempotency ──
const exited = await call("clientRegistry.recordExit", { id: manual.id, clientMutationId: "x1" });
check("manual exit", typeof exited.exitedAt === "number");
const exitedAgain = await call("clientRegistry.recordExit", { id: manual.id, clientMutationId: "x2" });
check("exit idempotent (same timestamp)", exitedAgain.exitedAt === exited.exitedAt);

// ── AADE transmission (mock) ──
const submitted = await call("clientRegistry.submitEntry", { id: manual.id, issuerVatNumber: "123456789", clientMutationId: "s1" });
check("submit → dclId", submitted.status === "submitted" && /^DCL/.test(submitted.dclId));
const submittedAgain = await call("clientRegistry.submitEntry", { id: manual.id, clientMutationId: "s2" });
check("re-submit idempotent", submittedAgain.dclId === submitted.dclId);

// transmitted entries cannot be deleted
let delBlocked = false;
try { await call("clientRegistry.deleteEntry", { id: manual.id, clientMutationId: "d1" }); }
catch (e: any) { delBlocked = /cannot be deleted/.test(e.message); }
check("transmitted entry delete blocked", delBlocked);

// untransmitted entries delete fine
const disposable = await call("clientRegistry.registerEntry", { vehiclePlate: "TMP-0001", entryType: "parking", clientMutationId: "m2" });
check("delete untransmitted", (await call("clientRegistry.deleteEntry", { id: disposable.id, clientMutationId: "d2" })).success === true);
check("deleted gone from list", !(await entries()).some((e: any) => e.id === disposable.id));

// kill switch
let killed = false;
try {
  await clientRegistryHandlers["clientRegistry.submitEntry"]({
    db, env: { ...env, MYDATA_ENABLED: "false" } as Env, auth: null as never,
    headers: new Headers(), session, args: { id: manual.id, clientMutationId: "s3" },
  });
} catch (e: any) { killed = /not enabled/.test(e.message); }
check("kill switch blocks submit", killed);

// ── cleanup ──
await sql`DELETE FROM client_registry_entries WHERE organization_id = ${orgId}`;
await sql`DELETE FROM repair_order_items WHERE organization_id = ${orgId}`;
await sql`DELETE FROM repair_orders WHERE organization_id = ${orgId}`;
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
