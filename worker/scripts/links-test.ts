// Direct handler test for product components / bundles / suppliers.
//   DATABASE_URL=... bun scripts/links-test.ts
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { productsServices } from "../src/db/schema";
import { catalogHandlers } from "../src/routes/catalog";
import { inventoryHandlers } from "../src/routes/inventory";
import { productCatalogLinkHandlers } from "../src/routes/productCatalogLinks";
import type { Env } from "../src/types";

const env = { DATABASE_URL: process.env.DATABASE_URL } as Env;
const db = getDb(env);
const session = {
  userId: "u-lnk", organizationId: `lnk-org-${Date.now()}`, role: "owner",
  user: { id: "u-lnk", email: "lnk@test" },
};
const all = { ...inventoryHandlers, ...catalogHandlers, ...productCatalogLinkHandlers };
const call = (name: string, args: Record<string, unknown>): Promise<any> =>
  all[name]({ db, env, auth: null as never, headers: new Headers(), session, args });

let failed = 0;
const check = (label: string, cond: boolean, extra = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failed++;
};
const expectThrow = async (label: string, re: RegExp, fn: () => Promise<unknown>) => {
  let msg = "";
  try { await fn(); } catch (e: any) { msg = e.message; }
  check(label, re.test(msg), msg || "(no throw)");
};

// seed: supplier(s) + inventory item + a direct "product" catalog item (cat 47)
const sup = await call("inventory.upsertInventorySupplier", { name: "Acme", clientMutationId: "s1" });
const sup2 = await call("inventory.upsertInventorySupplier", { name: "Beta", clientMutationId: "s2" });
const item = await call("inventory.upsertInventoryItem", { sku: "SK1", name: "Bolt", currentStock: 5, costPrice: 5, clientMutationId: "it1" });
const prod = await call("catalog.upsertCatalogItem", {
  customName: "Assembled Widget", defaultPrice: 50, vatRate: 24, unitLabel: "τεμ.",
  isMadeInHouse: true,
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Assembled Widget" },
  clientMutationId: "p1",
});
check("product is product-type", prod.itemType === "product");

// ── components ──────────────────────────────────────────────────────────────
const comp = await call("productComponents.upsertProductComponent", {
  productId: prod.id, inventoryItemId: item.id, quantityRequired: 2, unitCost: 5, wastePercent: 10,
  clientMutationId: "comp1",
});
check("component totalCost 11", comp.totalCost === 11, String(comp.totalCost));
const compList = await call("productComponents.listProductComponents", { productId: prod.id });
check("component listed (1)", compList.components.length === 1);
// duplicate same item -> update (still 1)
await call("productComponents.upsertProductComponent", {
  productId: prod.id, inventoryItemId: item.id, quantityRequired: 3, unitCost: 5, wastePercent: 10,
  clientMutationId: "comp2",
});
const cost = await call("productComponents.getProductComponentCost", { productId: prod.id });
check("component dedup -> count 1", cost.componentCount === 1);
check("component cost 16.5", Math.abs(cost.totalComponentCost - 16.5) < 1e-9, String(cost.totalComponentCost));
const usage = await call("productComponents.getInventoryItemUsage", { itemId: item.id });
check("item usage lists product", usage.usedInProducts.some((p: any) => p.productId === prod.id));
const compId = compList.components[0].id;
check("component delete", (await call("productComponents.deleteProductComponent", { productId: prod.id, componentId: compId, clientMutationId: "comp-del" })).success === true);

// ── suppliers ───────────────────────────────────────────────────────────────
const link1 = await call("productSuppliers.upsertProductSupplier", {
  productId: prod.id, supplierId: sup.id, costPrice: 4, isPrimary: true, clientMutationId: "ps1",
});
check("supplier link primary", link1.isPrimary === true && link1.supplierId === sup.id);
check("listSupplierProducts", (await call("productSuppliers.listSupplierProducts", { supplierId: sup.id })).some((l: any) => l.productId === prod.id));
// second supplier primary -> first demoted
await call("productSuppliers.upsertProductSupplier", {
  productId: prod.id, supplierId: sup2.id, costPrice: 3, isPrimary: true, clientMutationId: "ps2",
});
const supLinks = await call("productSuppliers.listProductSuppliers", { productId: prod.id });
const primaries = supLinks.filter((l: any) => l.isPrimary);
check("single primary enforced", primaries.length === 1 && primaries[0].supplierId === sup2.id);
check("two supplier links", supLinks.length === 2, String(supLinks.length));
check("supplier link delete", (await call("productSuppliers.deleteProductSupplier", { productId: prod.id, linkId: link1.id, clientMutationId: "ps-del" })).success === true);

// ── bundles ─────────────────────────────────────────────────────────────────
// classifier never yields itemType "bundle" via catalog, so set up a bundle
// parent directly (matches how bundles exist in data), child via catalog.
const parent = await call("catalog.upsertCatalogItem", {
  customName: "Combo", defaultPrice: 99, vatRate: 24, unitLabel: "τεμ.",
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Combo" },
  clientMutationId: "bp1",
});
await db.update(productsServices).set({ itemType: "bundle" }).where(eq(productsServices.publicId, parent.id));
const child = await call("catalog.upsertCatalogItem", {
  customName: "Child Item", defaultPrice: 10, vatRate: 24, unitLabel: "τεμ.",
  manualTemplate: { categoryCode: "47", categoryLabel: "Retail", templateName: "Child Item" },
  clientMutationId: "bc1",
});
const bl = await call("productBundles.upsertBundleComponent", {
  productId: parent.id, childProductId: child.id, quantityRequired: 2, clientMutationId: "bl1",
});
check("bundle link created", bl.childProductId === child.id && bl.quantityRequired === 2);
check("bundle list (1)", (await call("productBundles.listBundleComponents", { productId: parent.id })).length === 1);
await expectThrow("bundle self-include blocked", /cannot include itself/, () =>
  call("productBundles.upsertBundleComponent", { productId: parent.id, childProductId: parent.id, quantityRequired: 1, clientMutationId: "bl-self" }));
check("bundle link delete", (await call("productBundles.deleteBundleComponent", { productId: parent.id, componentId: bl.id, clientMutationId: "bl-del" })).success === true);

console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
if (failed) process.exit(1);
