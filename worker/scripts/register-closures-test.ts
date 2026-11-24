// Direct handler test for register closures — the per-location daily rule +
// reconciliation semantics.
//   DATABASE_URL=... bun scripts/register-closures-test.ts
// Covers: one closure per (date, location); a second LOCATION on the same
// date is allowed; the same (date, location) conflicts with 409; editing a
// closure doesn't self-conflict; idempotent replay via clientMutationId;
// single-closure dates keep the original org-wide warning checks;
// multi-closure dates reconcile the day aggregate + each drawer's own
// arithmetic; suggestions only list dates with no closure at all.
import { getDb, getSql, createPool } from "../src/db/client";
import { locationHandlers } from "../src/routes/locations";
import { registerClosureHandlers } from "../src/routes/registerClosures";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
if (!env.DATABASE_URL) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const db = getDb(env);
const sql = getSql(env);
const orgId = `rcl-org-${Date.now()}`;
const session = {
  userId: "u-rcl",
  organizationId: orgId,
  role: "owner",
  user: { id: "u-rcl", email: "rcl@test" },
};
const pool = createPool(env);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (handlers: Record<string, any>, name: string, args: Record<string, unknown>): Promise<any> =>
  handlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expect409 = async (label: string, run: () => Promise<unknown>) => {
  try {
    await run();
    check(label, false, "expected 409, got success");
  } catch (error) {
    const status = (error as { status?: number })?.status;
    check(label, status === 409, `status=${status ?? (error as Error)?.message}`);
  }
};

// ── fixtures: two locations ──
const locA = await call(locationHandlers, "locations.upsertLocation", {
  name: "Store A", type: "store", clientMutationId: "rcl-loc-a",
});
const locB = await call(locationHandlers, "locations.upsertLocation", {
  name: "Store B", type: "store", clientMutationId: "rcl-loc-b",
});
check("two locations created", Boolean(locA.publicId && locB.publicId));

const D1 = "2026-06-01"; // multi-closure date
const D2 = "2026-06-02"; // single-closure date
const D3 = "2026-06-03"; // sales, no closure → suggestion

// sales: D1 has €100 cash + €50 card; D2 has €30 cash; D3 has €10 cash.
// Inserted directly — the views builder only reads saleDate/amount/
// paymentMethod/deletedAt, and the sale handler would demand a full catalog
// item fixture chain that is irrelevant to closure semantics.
const sale = (n: string, d: string, amount: number, method: string) =>
  sql`INSERT INTO customer_sales (id, organization_id, public_id, created_at, sale_date, amount, payment_method)
      VALUES (gen_random_uuid(), ${orgId}, ${n}, ${Date.now()}, ${d}, ${amount}, ${method})`;
await sale("SAL-RCL1", D1, 100, "cash");
await sale("SAL-RCL2", D1, 50, "card");
await sale("SAL-RCL3", D2, 30, "cash");
await sale("SAL-RCL4", D3, 10, "cash");

// ── the per-location rule ──
await call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
  date: D1, locationId: locA.publicId,
  openingCash: 100, cashSales: 100, cardSales: 40, totalSales: 140,
  closingCash: 200, clientMutationId: "rcl-c1",
});
check("closure at location A created", true);

// same date, DIFFERENT location → allowed (this was the reported blocker)
await call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
  date: D1, locationId: locB.publicId,
  openingCash: 50, cashSales: 0, cardSales: 10, totalSales: 10,
  closingCash: 60, clientMutationId: "rcl-c2",
});
check("same date at location B allowed", true);

// same date + SAME location → 409
await expect409("same date+location conflicts", () =>
  call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
    date: D1, locationId: locA.publicId,
    openingCash: 0, cashSales: 1, cardSales: 0, totalSales: 1,
    closingCash: 1, clientMutationId: "rcl-c3",
  }),
);

// idempotent replay of an earlier create (same clientMutationId) → receipt, no dup
await call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
  date: D1, locationId: locB.publicId,
  openingCash: 50, cashSales: 0, cardSales: 10, totalSales: 10,
  closingCash: 60, clientMutationId: "rcl-c2",
});
const afterReplay = await call(registerClosureHandlers, "registerClosures.listRegisterClosures", {});
check(
  "replay did not duplicate",
  afterReplay.items.filter((i: any) => i.date === D1).length === 2,
  `D1 closures=${afterReplay.items.filter((i: any) => i.date === D1).length}`,
);

// single-closure date for the classic warning semantics
await call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
  date: D2, locationId: locA.publicId,
  openingCash: 100, cashSales: 30, cardSales: 0, totalSales: 30,
  closingCash: 130, clientMutationId: "rcl-c4",
});

// editing an existing closure must not conflict with itself
const d2row = (await call(registerClosureHandlers, "registerClosures.listRegisterClosures", {}))
  .items.find((i: any) => i.date === D2);
await call(registerClosureHandlers, "registerClosures.upsertRegisterClosure", {
  id: d2row.id, date: D2, locationId: locA.publicId,
  openingCash: 100, cashSales: 30, cardSales: 0, totalSales: 30,
  closingCash: 131, notes: "edited", clientMutationId: "rcl-c5",
});
check("edit does not self-conflict", true);

// ── reconciliation ──
const view = await call(registerClosureHandlers, "registerClosures.listRegisterClosures", {});
const d1rows = view.items.filter((i: any) => i.date === D1);
const d2 = view.items.find((i: any) => i.date === D2);

check("closures carry locationId", d1rows.every((r: any) => typeof r.locationId === "string"));

// D1 aggregate: declared totals 140+10=150 vs expected 150 → NO sales warning;
// declared card 40+10=50 vs expected 50 → NO card warning.
check(
  "multi-closure day with matching aggregate has no sales/card warnings",
  d1rows.every((r: any) => !r.warnings.some((w: any) => w.type === "sales_total_mismatch" || w.type === "card_sales_mismatch")),
  JSON.stringify(d1rows.flatMap((r: any) => r.warnings)),
);
// Drawer arithmetic per register: A: 100+100=200=closing ✓; B: 50+0=50 ≠ 60 → warning on B only.
const aWarn = d1rows.find((r: any) => r.locationId === locA.publicId)?.warnings ?? [];
const bWarn = d1rows.find((r: any) => r.locationId === locB.publicId)?.warnings ?? [];
check("drawer A clean", !aWarn.some((w: any) => w.type === "cash_total_mismatch"), JSON.stringify(aWarn));
check(
  "drawer B flagged by its own arithmetic",
  bWarn.some((w: any) => w.type === "cash_total_mismatch" && w.expected === 50 && w.declared === 60),
  JSON.stringify(bWarn),
);

// D2 single closure: classic org-wide semantics — closing 131 vs 100+30 → cash warning.
check(
  "single-closure day keeps original checks",
  d2.warnings.some((w: any) => w.type === "cash_total_mismatch" && w.expected === 130 && w.declared === 131),
  JSON.stringify(d2.warnings),
);

// D3: sales but no closure → suggested; D1/D2 not suggested.
const suggestionDates = view.suggestions.map((s: any) => s.date);
check("uncovered day suggested", suggestionDates.includes(D3));
check("covered days not suggested", !suggestionDates.includes(D1) && !suggestionDates.includes(D2));

// ── cleanup ──
await sql`DELETE FROM register_closures WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customer_sales WHERE organization_id = ${orgId}`;
await sql`DELETE FROM customers WHERE organization_id = ${orgId}`;
await sql`DELETE FROM locations WHERE organization_id = ${orgId}`;
await sql`DELETE FROM mutation_receipts WHERE organization_id = ${orgId}`;
await sql`DELETE FROM activity_log WHERE organization_id = ${orgId}`;
await sql`DELETE FROM domain_events WHERE organization_id = ${orgId}`;
await pool.end().catch(() => undefined);

console.log(failed ? `\n${failed} check(s) FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
