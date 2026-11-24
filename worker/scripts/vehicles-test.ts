// Direct handler test for vehicles + service appointments (+ convert to RO).
//   DATABASE_URL=... bun scripts/vehicles-test.ts
import { getDb } from "../src/db/client";
import { customerHandlers } from "../src/routes/customers";
import { serviceAppointmentHandlers } from "../src/routes/serviceAppointments";
import { vehicleHandlers } from "../src/routes/vehicles";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-veh", organizationId: `veh-org-${Date.now()}`, role: "owner",
  user: { id: "u-veh", email: "veh@test" },
};
const all = { ...customerHandlers, ...vehicleHandlers, ...serviceAppointmentHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectThrow = async (label: string, re: RegExp, fn: () => Promise<unknown>) => {
  let m = ""; try { await fn(); } catch (e: any) { m = e.message; }
  check(label, re.test(m), m || "(no throw)");
};

const cust = await call("customers.upsertCustomer", { customerType: "individual", fullName: "Owner", country: "GRC", customerSegment: "new", preferredContactMethod: "email", marketingConsent: false, clientMutationId: "c1" });

// ── vehicles ────────────────────────────────────────────────────────────────
const vA = await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Toyota", model: "Corolla", year: 2020, mileage: 40000, clientMutationId: "v1" });
check("vehicle VEH id", /^VEH-/.test(vA.id));
check("vehicle make", vA.make === "Toyota");
check("get vehicle", (await call("vehicles.getVehicle", { id: vA.id }))?.id === vA.id);
check("list vehicles >=1", (await call("vehicles.listVehicles", {})).length >= 1);
const m = await call("vehicles.updateVehicleMileage", { id: vA.id, mileage: 50000, clientMutationId: "vm1" });
check("mileage updated 50000", m.mileage === 50000);
// switch to customer-owned
const owned = await call("vehicles.upsertVehicle", { id: vA.id, ownership: "customer", customerId: cust.publicId, make: "Toyota", model: "Corolla", clientMutationId: "v1-upd" });
check("customer-owned link", owned.customerPublicId === cust.publicId);
check("idempotent upsert", (await call("vehicles.upsertVehicle", { id: vA.id, ownership: "customer", customerId: cust.publicId, make: "X", model: "Y", clientMutationId: "v1-upd" })).make === "Toyota");

// ── appointments ────────────────────────────────────────────────────────────
const appt = await call("serviceAppointments.upsertServiceAppointment", {
  vehicleId: vA.id, scheduledStart: "2026-05-01T09:00", status: "scheduled", appointmentType: "service", notes: "Brake check", clientMutationId: "a1",
});
check("appt APT id", /^APT-/.test(appt.id));
check("appt vehicle link", appt.vehiclePublicId === vA.id);
check("appt inherits customer", appt.customerPublicId === cust.publicId);
check("appt list 1", (await call("serviceAppointments.listServiceAppointments", {})).length === 1);
const st = await call("serviceAppointments.updateServiceAppointmentStatus", { id: appt.id, status: "confirmed", clientMutationId: "a-st" });
check("appt status confirmed", st.status === "confirmed");

// convert to repair order
const conv = await call("serviceAppointments.convertAppointmentToRepairOrder", { id: appt.id, clientMutationId: "a-conv", syncId: "ROR-AAAA1111" });
check("convert returns RO", /^ROR-/.test(conv.repairOrderPublicId));
const apptAfter = await call("serviceAppointments.getServiceAppointment", { id: appt.id });
check("appt linked to RO", apptAfter.repairOrderPublicId === conv.repairOrderPublicId);
check("appt now in_progress", apptAfter.status === "in_progress");
const conv2 = await call("serviceAppointments.convertAppointmentToRepairOrder", { id: appt.id, clientMutationId: "a-conv2" });
check("convert idempotent (same RO)", conv2.repairOrderPublicId === conv.repairOrderPublicId);

// ── delete guards ───────────────────────────────────────────────────────────
await expectThrow("vehicle delete blocked by open RO", /open repair orders/, () =>
  call("vehicles.deleteVehicle", { id: vA.id, clientMutationId: "v-del-blocked" }));

const vB = await call("vehicles.upsertVehicle", { ownership: "dealer_stock", make: "Honda", model: "Civic", clientMutationId: "v2" });
check("standalone vehicle delete", (await call("vehicles.deleteVehicle", { id: vB.id, clientMutationId: "v2-del" })).success === true);
check("deleted vehicle gone", (await call("vehicles.getVehicle", { id: vB.id })) === null);

// appointment delete
check("appt delete", (await call("serviceAppointments.deleteServiceAppointment", { id: appt.id, clientMutationId: "a-del" })).success === true);
check("appt gone", (await call("serviceAppointments.getServiceAppointment", { id: appt.id })) === null);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
