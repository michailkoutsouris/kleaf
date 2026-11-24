// Tests the activity RPC layer end-to-end against dev Neon: list (any member),
// and reverse gated to owner/admin (the role hierarchy). Drives the REAL
// customer handler to produce a logged action, then the REAL activity handlers.
//   DATABASE_URL=... bun scripts/activity-rpc-test.ts
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { customerHandlers } from "../src/routes/customers";
import { activityHandlers } from "../src/routes/activity";

// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });
const org = `actrpc-${Date.now()}`;

const session = (role: string) => ({
  organizationId: org,
  userId: `user-${role}`,
  user: { id: `user-${role}`, email: `${role}@test.gr`, name: `${role} person` },
  role,
});
const ctx = (role: string, args: Record<string, any>) => ({
  db,
  pool,
  env: {} as any,
  session: session(role),
  args,
} as any);

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed++;
};
const expectStatus = async (p: Promise<unknown>, status: number) => {
  try {
    await p;
    return false;
  } catch (e: any) {
    return e?.status === status;
  }
};

try {
  // produce a logged "create" via the real handler
  const created = await (customerHandlers as any)["customers.upsertCustomer"](
    ctx("owner", {
      customerType: "individual",
      fullName: "RPC Test Co",
      country: "GR",
      clientMutationId: "rpc-cmid-1",
    }),
  );
  const pub = created.public_id ?? created.publicId;

  // activity.list — any member can read
  const listed: any = await (activityHandlers as any)["activity.list"](ctx("viewer", {}));
  check("list returns the logged create", Array.isArray(listed.entries) && listed.entries.some((e: any) => e.entityPublicId === pub && e.action === "create"));
  const entry = listed.entries.find((e: any) => e.entityPublicId === pub && e.action === "create");
  check("list marks customer entry reversible", entry?.reversible === true);

  // role hierarchy on reverse: viewer + editor forbidden (403), owner/admin allowed
  check("viewer reverse → 403", await expectStatus((activityHandlers as any)["activity.reverse"](ctx("viewer", { id: entry.id })), 403));
  check("editor reverse → 403", await expectStatus((activityHandlers as any)["activity.reverse"](ctx("editor", { id: entry.id })), 403));
  check("viewer reverseAnalyze → 403", await expectStatus((activityHandlers as any)["activity.reverseAnalyze"](ctx("viewer", { id: entry.id })), 403));

  // owner can analyze + reverse
  const analysis: any = await (activityHandlers as any)["activity.reverseAnalyze"](ctx("owner", { id: entry.id }));
  check("owner analyze → canReverse (no deps)", analysis.canReverse === true && analysis.reversible === true);

  const result: any = await (activityHandlers as any)["activity.reverse"](ctx("admin", { id: entry.id }));
  check("admin reverse → reversed", result.reversed === true);

  // list now shows the entry reversed + a reverse row
  const after: any = await (activityHandlers as any)["activity.list"](ctx("owner", {}));
  const reEntry = after.entries.find((e: any) => e.id === entry.id);
  check("reversed entry has reversedAt", reEntry?.reversedAt != null);
  check("a 'reverse' entry is listed", after.entries.some((e: any) => e.action === "reverse" && e.entityPublicId === pub));

  // re-reverse is a no-op
  const again: any = await (activityHandlers as any)["activity.reverse"](ctx("owner", { id: entry.id }));
  check("re-reverse → alreadyReversed no-op", again.reversed === false && again.alreadyReversed === true);

  for (const t of ["activity_log", "customers"]) {
    await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [org]);
  }
  check("cleanup", true);
} catch (error) {
  console.error("ERROR", error);
  failed++;
} finally {
  await pool.end();
}

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
