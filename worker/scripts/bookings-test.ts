// Direct handler test for bookings/accommodation CRUD.
//   DATABASE_URL=... bun scripts/bookings-test.ts
import { getDb } from "../src/db/client";
import { bookingHandlers } from "../src/routes/bookings";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-bkg", organizationId: `bkg-org-${Date.now()}`, role: "owner",
  user: { id: "u-bkg", email: "bkg@test" },
};
const all = { ...bookingHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

const base = {
  platform: "airbnb", guestName: "John Guest", guestEmail: "john@guest.com", guestCountry: "gr",
  guestPhone: "+30 694 123 4567",
  checkInDate: "2026-08-01", checkOutDate: "2026-08-05", numNights: 4, numGuests: 2,
  totalPrice: 400, environmentTax: 8, bookingDate: "2026-07-01",
};

const b = await call("bookings.upsertBooking", { ...base, clientMutationId: "b1", syncId: "BKG-SYNC1" });
check("booking BKG id", /^BKG-/.test(b.id));
check("booking status confirmed", b.bookingStatus === "confirmed");
check("booking country normalized to alpha3", b.guestCountry === "GRC", b.guestCountry);
check("booking phone normalized to E.164", b.guestPhone === "+306941234567", b.guestPhone);
check("booking total 400", b.totalPrice === 400);

// invalid country is rejected (parity with Convex toOptionalAlpha3Country)
let cErr = "";
try { await call("bookings.upsertBooking", { ...base, guestCountry: "Wakanda", clientMutationId: "b-badc" }); } catch (e: any) { cErr = e.message; }
check("invalid country rejected", /country is invalid/i.test(cErr), cErr);
check("booking get", (await call("bookings.getBooking", { id: b.id }))?.id === b.id);
check("booking list 1", (await call("bookings.listBookings", {})).length === 1);
check("upsert idempotent", (await call("bookings.upsertBooking", { ...base, totalPrice: 999, clientMutationId: "b1" })).totalPrice === 400);

const upd = await call("bookings.upsertBooking", { id: b.id, ...base, totalPrice: 450, clientMutationId: "b2" });
check("booking updated total 450", upd.totalPrice === 450);

await call("bookings.setMyDataStatus", { bookingId: b.id, submissionType: "income", submitted: true, clientMutationId: "b-md1" });
check("mydata income submitted", (await call("bookings.getBooking", { id: b.id })).mydataIncomeSubmitted === true);
await call("bookings.setMyDataStatus", { bookingId: b.id, submissionType: "tax", submitted: true, clientMutationId: "b-md2" });
check("mydata tax submitted", (await call("bookings.getBooking", { id: b.id })).mydataTaxSubmitted === true);

// myDATA-submitted bookings are delete-guarded (books already filed).
let guardErr = "";
try {
  await call("bookings.deleteBooking", { id: b.id, clientMutationId: "b-del-blocked" });
} catch (e) {
  guardErr = e instanceof Error ? e.message : String(e);
}
check("delete blocked while myDATA submitted", /myDATA/i.test(guardErr), guardErr);
await call("bookings.setMyDataStatus", { bookingId: b.id, submissionType: "income", submitted: false, clientMutationId: "b-md3" });
await call("bookings.setMyDataStatus", { bookingId: b.id, submissionType: "tax", submitted: false, clientMutationId: "b-md4" });

check("delete booking", (await call("bookings.deleteBooking", { id: b.id, clientMutationId: "b-del" })).success === true);
check("booking gone", (await call("bookings.getBooking", { id: b.id })) === null);
check("list empty after delete", (await call("bookings.listBookings", {})).length === 0);
check("delete idempotent", (await call("bookings.deleteBooking", { id: b.id, clientMutationId: "b-del" })).success === true);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
