// Direct handler test for catalog (products/services + AADE classifier).
//   DATABASE_URL=... bun scripts/catalog-test.ts
import { getDb } from "../src/db/client";
import { catalogHandlers } from "../src/routes/catalog";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-cat", organizationId: `cat-org-${Date.now()}`, role: "owner",
  user: { id: "u-cat", email: "cat@test" },
};
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  catalogHandlers[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

// Mandatory-location rule: seed the test org's default location.
{
  const { getSql } = await import("../src/db/client");
  const sql = getSql(env);
  await sql`
    INSERT INTO locations (id, organization_id, public_id, created_at, name, type, is_default, is_active)
    VALUES (${crypto.randomUUID()}, ${session.organizationId}, 'LOC-TESTSEED', ${Date.now()}, 'Test HQ', 'warehouse', true, true)
  `;
}

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};

// AADE: category 62 (division 62 ∈ 58–66) => service, even if itemType says product
const svc = await call("catalog.upsertCatalogItem", {
  customName: "Web Dev", defaultPrice: 100, vatRate: 24, unitLabel: "ώρα",
  manualTemplate: { categoryCode: "62", categoryLabel: "Programming", templateName: "Web Dev", itemType: "product" },
  clientMutationId: "c-svc", syncId: "PSV-AAAA1111",
});
check("service classified by category 62", svc.itemType === "service", svc.itemType);
check("service has PSV id", /^PSV-/.test(svc.id));
const svcTemplateId = svc.templateId;

// AADE: category 47 (retail, not a service division) => product
const prod = await call("catalog.upsertCatalogItem", {
  customName: "Spark Plug", defaultPrice: 5, vatRate: 24, unitLabel: "τεμ.",
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Spark Plug", itemType: "service" },
  clientMutationId: "c-prod",
});
check("product classified by category 47", prod.itemType === "product", prod.itemType);

// idempotent
const dupSvc = await call("catalog.upsertCatalogItem", {
  customName: "SHOULD NOT CHANGE", defaultPrice: 1, vatRate: 0, unitLabel: "x",
  manualTemplate: { categoryCode: "62", categoryLabel: "Programming", templateName: "Web Dev" },
  clientMutationId: "c-svc",
});
check("idempotent create", dupSvc.customName === "Web Dev");

// duplicate-template guard (same template already in catalog)
let dupBlocked = false;
try {
  await call("catalog.upsertCatalogItem", {
    templateId: svcTemplateId, customName: "Dup", defaultPrice: 1, vatRate: 0, unitLabel: "x",
    clientMutationId: "c-dup",
  });
} catch (e: any) { dupBlocked = /already added to catalog/.test(e.message); }
check("duplicate template blocked", dupBlocked);

// get + list
check("get returns item", (await call("catalog.getCatalogItem", { id: svc.id }))?.id === svc.id);
const list = await call("catalog.listCatalogItems", {});
check("list has 2 items", list.length === 2, String(list.length));
check("listTemplates returns array", Array.isArray(await call("catalog.listTemplates", {})));

// update
const upd = await call("catalog.upsertCatalogItem", {
  id: svc.id, templateId: svcTemplateId, customName: "Web Development", defaultPrice: 120, vatRate: 24, unitLabel: "ώρα",
  clientMutationId: "c-upd",
});
check("updated name", upd.customName === "Web Development");
check("updated price", upd.defaultPrice === 120);

// delete
const del = await call("catalog.deleteCatalogItem", { id: svc.id, clientMutationId: "c-del" });
check("delete ok", del.success === true);
check("deleted gone", (await call("catalog.getCatalogItem", { id: svc.id })) === null);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
