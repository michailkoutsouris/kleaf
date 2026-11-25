// Direct handler test: register closures (Postgres). The customer-sale cases
// run on the business file in tests/local/sales.test.ts; these join that
// parity run with "Register closures on SQLite".
//   DATABASE_URL=... bun scripts/sales-test.ts
import { getDb, getSql } from "../src/db/client";
import { registerClosureHandlers } from "../src/routes/registerClosures";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-sale", organizationId: `sale-org-${Date.now()}`, role: "owner",
  user: { id: "u-sale", email: "sale@test" },
};
const all = { ...registerClosureHandlers };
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

// The card sale the closure expects, seeded by SQL as sales are not on Postgres any more.
await getSql(env)`INSERT INTO customer_sales (id, organization_id, public_id, sale_date, amount, payment_method, payment_status, paid_amount, created_at)
  VALUES (${crypto.randomUUID()}, ${session.organizationId}, 'SAL-BBBB2222', '2026-02-03', 50, 'card', 'paid', 50, ${Date.now()})`;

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
