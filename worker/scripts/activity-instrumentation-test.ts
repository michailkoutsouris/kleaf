// Drives the REAL customer handlers and asserts the activity log is written
// correctly (create/update/delete) and idempotently (no double-log on retry).
//   DATABASE_URL=... bun scripts/activity-instrumentation-test.ts
import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "../src/db/schema";
import { customerHandlers } from "../src/routes/customers";

// @ts-expect-error Bun global
neonConfig.webSocketConstructor = WebSocket;

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(neon(process.env.DATABASE_URL!), { schema, casing: "snake_case" });
const org = `actinstr-${Date.now()}`;
const session = {
  organizationId: org,
  userId: "user-123",
  user: { id: "user-123", email: "owner@test.gr", name: "Owner Person" },
  role: "owner",
};

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed++;
};
const call = (name: string, args: Record<string, any>) =>
  (customerHandlers as any)[name]({ db, session, args, pool, env: { DATABASE_URL: process.env.DATABASE_URL } } as any);
const acts = async (action: string) =>
  (
    await pool.query(
      `SELECT * FROM "activity_log" WHERE organization_id=$1 AND action=$2 ORDER BY created_at`,
      [org, action],
    )
  ).rows as any[];

try {
  // create
  const created = await call("customers.upsertCustomer", {
    customerType: "individual",
    fullName: "Nikos Test",
    country: "GR",
    clientMutationId: "cmid-1",
  });
  const pub = created.public_id ?? created.publicId;
  let createRows = await acts("create");
  check("create logged", createRows.length === 1 && createRows[0].entity_type === "customer");
  check("create has actor + label", createRows[0]?.actor_user_id === "user-123" && createRows[0]?.entity_label === "Nikos Test");
  check("create snapshot is snake_case (full_name)", !!createRows[0]?.after?.full_name);
  check("create before is null", createRows[0]?.before == null);

  // retry create with SAME clientMutationId → receipt short-circuits, no new log
  await call("customers.upsertCustomer", {
    customerType: "individual",
    fullName: "Nikos Test",
    country: "GR",
    clientMutationId: "cmid-1",
  });
  createRows = await acts("create");
  check("retry does NOT double-log (idempotent)", createRows.length === 1, `count=${createRows.length}`);

  // update
  await call("customers.upsertCustomer", {
    id: pub,
    customerType: "individual",
    fullName: "Nikos Renamed",
    country: "GR",
    clientMutationId: "cmid-2",
  });
  const updateRows = await acts("update");
  check("update logged", updateRows.length === 1);
  check("update before/after differ on full_name", updateRows[0]?.before?.full_name === "Nikos Test" && updateRows[0]?.after?.full_name === "Nikos Renamed");

  // delete
  await call("customers.deleteCustomer", { id: pub, clientMutationId: "cmid-3" });
  const deleteRows = await acts("delete");
  check("delete logged", deleteRows.length === 1 && deleteRows[0]?.before?.full_name === "Nikos Renamed");

  // delete of an absent row → no log (no state change)
  await call("customers.deleteCustomer", { id: "CUS-NOPE0000", clientMutationId: "cmid-4" });
  check("delete of absent row not logged", (await acts("delete")).length === 1);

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
