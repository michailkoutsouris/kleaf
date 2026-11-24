// Direct handler test for the locations domain + the mandatory-location rules.
//   DATABASE_URL=... bun scripts/locations-test.ts
// Covers: CRUD + receipts idempotency, org scoping, first-location-is-default,
// requireLocation/resolveRequiredLocation, mandatory-on-create for a dependent
// entity (catalog), and the manual delete blocker.
import { getDb, getSql, createPool } from "../src/db/client";
import {
  locationHandlers,
  requireLocation,
  resolveRequiredLocation,
} from "../src/routes/locations";
import { catalogHandlers } from "../src/routes/catalog";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
if (!env.DATABASE_URL) {
  console.error("DATABASE_URL required");
  process.exit(1);
}
const db = getDb(env);
const sql = getSql(env);
const orgId = `loc-org-${Date.now()}`;
const otherOrgId = `${orgId}-other`;
const session = {
  userId: "u-loc",
  organizationId: orgId,
  role: "owner",
  user: { id: "u-loc", email: "loc@test" },
};
const pool = createPool(env);
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  locationHandlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// ── CRUD + idempotency ──
// "Default" is derived, never stored: the org's ONLY active location is the
// default; with two or more, NONE is (records must choose explicitly). A save
// without a code auto-generates the next "<PREFIX>-NN" for its type.
const created = await call("locations.upsertLocation", {
  name: "Central Warehouse", type: "warehouse",
  city: "Athens", clientMutationId: "l-1",
});
check("create → LOC- public id", /^LOC-/.test(created.publicId));
check("only location → derived default", created.isDefault === true);
check("empty code auto-generated (WHS-01)", created.code === "WHS-01");

const replay = await call("locations.upsertLocation", {
  name: "SHOULD NOT CHANGE", type: "store", clientMutationId: "l-1",
});
check("idempotent create (receipt replay)", replay.publicId === created.publicId && replay.name === "Central Warehouse");

// While single: the fallback + inheritance paths work (tested before adding a 2nd).
check("resolveRequiredLocation falls back to the single location",
  (await resolveRequiredLocation(db, orgId, undefined)) === created.publicId);
const catalogCallEarly = (args: Record<string, unknown>) =>
  catalogHandlers["catalog.upsertCatalogItem"]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });
const item = await catalogCallEarly({
  customName: "Located Product", defaultPrice: 10, vatRate: 24, unitLabel: "τεμ.",
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Located Product" },
  clientMutationId: "l-cat-1",
});
check("catalog create inherits the single location", item.locationId === created.publicId);

const second = await call("locations.upsertLocation", {
  name: "Downtown Store", type: "store", clientMutationId: "l-2",
});
check("second location created", /^LOC-/.test(second.publicId));
check("second empty code auto-generated (STR-01)", second.code === "STR-01");
check("with two locations NOTHING is default", second.isDefault === false);
const listAfter = await call("locations.listLocations", {});
check("list returns both", listAfter.length === 2);
check("derived default gone from BOTH once there are two",
  listAfter.every((l: any) => l.isDefault === false));

// With several locations, no explicit id → 400 (never guess).
let multiRejected = false;
try { await resolveRequiredLocation(db, orgId, undefined); } catch { multiRejected = true; }
check("resolveRequiredLocation 400s with several locations", multiRejected);

const updated = await call("locations.upsertLocation", {
  id: created.publicId, name: "Central Warehouse 2", type: "warehouse", code: "WHS-01", clientMutationId: "l-3",
});
check("update by public id", updated.name === "Central Warehouse 2" && updated.publicId === created.publicId);
check("update keeps the explicit code", updated.code === "WHS-01");

// ── org scoping ──
const otherSession = { ...session, organizationId: otherOrgId };
const otherList = await locationHandlers["locations.listLocations"]({
  db, env, auth: null as never, headers: new Headers(), session: otherSession, args: {}, pool,
});
check("other org sees nothing", otherList.length === 0);

// ── requireLocation / resolveRequiredLocation ──
check("requireLocation validates org-scoped", (await requireLocation(db, orgId, created.publicId)) === created.publicId);
let foreignRejected = false;
try { await requireLocation(db, otherOrgId, created.publicId); } catch { foreignRejected = true; }
check("requireLocation rejects foreign-org id", foreignRejected);
let noDefaultRejected = false;
try { await resolveRequiredLocation(db, otherOrgId, undefined); } catch { noDefaultRejected = true; }
check("resolveRequiredLocation 400s with no locations at all", noDefaultRejected);

// ── mandatory-on-create for a dependent entity (catalog) ──
const catalogCall = (args: Record<string, unknown>) =>
  catalogHandlers["catalog.upsertCatalogItem"]({ db, env, auth: null as never, headers: new Headers(), session, args, pool });
const item2 = await catalogCall({
  customName: "Explicit Product", defaultPrice: 10, vatRate: 24, unitLabel: "τεμ.",
  locationId: created.publicId,
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Explicit Product" },
  clientMutationId: "l-cat-2",
});
check("catalog create honors explicit location", item2.locationId === created.publicId);

// several locations + no explicit id: create must fail (never guess)
let multiLocEnforced = false;
try {
  await catalogCall({
    customName: "Ambiguous Loc", defaultPrice: 1, vatRate: 0, unitLabel: "x",
    manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Ambiguous Loc" },
    clientMutationId: "l-cat-4",
  });
} catch (e: any) { multiLocEnforced = /Location is required/.test(e.message); }
check("catalog create with several locations and no explicit id → 400", multiLocEnforced);

// no-default org: create must fail
let mandatoryEnforced = false;
try {
  await catalogHandlers["catalog.upsertCatalogItem"]({
    db, env, auth: null as never, headers: new Headers(), session: otherSession,
    args: {
      customName: "No Loc", defaultPrice: 1, vatRate: 0, unitLabel: "x",
      manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "No Loc" },
      clientMutationId: "l-cat-3",
    }, pool,
  });
} catch (e: any) { mandatoryEnforced = /Location is required/.test(e.message); }
check("catalog create without any location → 400", mandatoryEnforced);

// ── delete guard: referenced location has MANUAL blockers ──
let deleteBlocked = false;
try {
  await call("locations.deleteLocation", { id: created.publicId, clientMutationId: "l-4" });
} catch (e: any) { deleteBlocked = /referenced|Resolve these first/i.test(e.message); }
check("delete of referenced location blocked (manual)", deleteBlocked);

// unreferenced location deletes fine
const disposable = await call("locations.upsertLocation", {
  name: "Temp", type: "other", clientMutationId: "l-5",
});
const del = await call("locations.deleteLocation", { id: disposable.publicId, clientMutationId: "l-6" });
check("unreferenced location deletes", del.success === true);
const afterDelete = await call("locations.listLocations", {});
check("soft-deleted location gone from list", !afterDelete.some((l: any) => l.publicId === disposable.publicId));

// ── cleanup ──
for (const o of [orgId, otherOrgId]) {
  await sql`DELETE FROM products_services WHERE organization_id = ${o}`;
  await sql`DELETE FROM product_service_templates WHERE organization_id = ${o}`;
  await sql`DELETE FROM locations WHERE organization_id = ${o}`;
  await sql`DELETE FROM mutation_receipts WHERE organization_id = ${o}`;
  await sql`DELETE FROM activity_log WHERE organization_id = ${o}`;
  await sql`DELETE FROM domain_events WHERE organization_id = ${o}`;
}

console.log(failed ? `\n${failed} check(s) FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
