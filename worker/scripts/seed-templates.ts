// Seeds the global product/service templates (the ~650 NACE/AADE premade
// templates shown on /operations/products-services) into product_service_templates.
// Idempotent: skips (categoryCode, templateName) pairs that already exist.
// Run against a branch:  DATABASE_URL=... bun scripts/seed-templates.ts
import { readFileSync } from "node:fs";
import { getDb } from "../src/db/client";
import { productServiceTemplates } from "../src/db/schema";
import { getSectorByCategoryCode } from "../src/lib/naceSectors";
import { generatePublicIdCandidate } from "../src/lib/publicIds";
import { buildCreateSyncFields } from "../src/lib/sync";
import type { Env } from "../src/types";

const CSV = new URL("../../data/nace_templates_preview.csv", import.meta.url);
const db = getDb({ DATABASE_URL: process.env.DATABASE_URL } as Env);

// Every field is double-quoted; Greek labels contain commas, so parse the
// quoted tokens rather than splitting on ",".
function parseRow(line: string): string[] | null {
  const cells = [...line.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  return cells.length >= 4 ? cells : null;
}

const lines = readFileSync(CSV, "utf8").split(/\r?\n/).filter((l) => l.trim());
const parsed = lines
  .map(parseRow)
  .filter((r): r is string[] => Boolean(r))
  .map(([categoryCode, categoryLabel, templateName, itemType, unitLabel]) => ({
    categoryCode: categoryCode.trim(),
    categoryLabel: categoryLabel.trim(),
    templateName: templateName.trim(),
    itemType: itemType?.trim() === "service" ? "service" : "product",
    unitLabel: (unitLabel?.trim() || "τεμ."),
  }))
  .filter((r) => r.categoryCode && r.categoryLabel && r.templateName);

console.log(`parsed ${parsed.length} template rows from CSV`);

// Existing (categoryCode|templateName) pairs to skip — keeps the seed re-runnable.
const existing = await db.select().from(productServiceTemplates);
const seen = new Set(
  existing
    .filter((t) => t.deletedAt == null)
    .map((t) => `${t.categoryCode}|${t.templateName}`),
);
const usedPublicIds = new Set(existing.map((t) => t.publicId));
console.log(`already present: ${existing.length} rows (${seen.size} active pairs)`);

const now = Date.now();
const toInsert: (typeof productServiceTemplates.$inferInsert)[] = [];
for (const r of parsed) {
  const key = `${r.categoryCode}|${r.templateName}`;
  if (seen.has(key)) continue;
  seen.add(key);
  let publicId = generatePublicIdCandidate("productServiceTemplates");
  while (usedPublicIds.has(publicId))
    publicId = generatePublicIdCandidate("productServiceTemplates");
  usedPublicIds.add(publicId);
  const sector = getSectorByCategoryCode(r.categoryCode);
  toInsert.push({
    publicId,
    categoryCode: r.categoryCode,
    categoryLabel: r.categoryLabel,
    templateName: r.templateName,
    sectorCode: sector?.code ?? null,
    sectorLabel: sector?.label ?? null,
    itemType: r.itemType,
    vatRate: 24,
    unitLabel: r.unitLabel,
    isCustom: false,
    isActive: true,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  });
}

console.log(`inserting ${toInsert.length} new templates…`);
const BATCH = 100;
let inserted = 0;
for (let i = 0; i < toInsert.length; i += BATCH) {
  const batch = toInsert.slice(i, i + BATCH);
  if (batch.length === 0) continue;
  await db.insert(productServiceTemplates).values(batch);
  inserted += batch.length;
  console.log(`  …${inserted}/${toInsert.length}`);
}

const finalCount = (await db.select().from(productServiceTemplates)).filter(
  (t) => t.deletedAt == null && t.isActive !== false && t.isCustom !== true,
).length;
console.log(`\nDONE — inserted ${inserted}; active global templates now: ${finalCount}`);
