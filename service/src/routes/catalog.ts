// The catalog of products, services and bundles on the business file. The
// owner decides whether an item is a product, a service or a bundle: the
// classification code is optional and never overrides that choice. Units are
// stored as unit codes ("pcs", "hour", …) that the UI shows in its language.
import { RECENT_LIST_DEFAULT } from "../../../src/shared/field-limits";
import { and, eq, inArray, isNull } from "drizzle-orm";

import starterCatalog from "../../../data/greek-starter-catalog.json";
import { naceSectionOf, normalizeNaceSection } from "../../../src/shared/nace";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { runBulkChange } from "../local/bulk";
import { checkImportRows as checkRows, FieldError, importAmount, runImport, type ImportRequest } from "../local/imports";
import { runMutation } from "../local/mutations";
import { inventoryItems, productInventoryComponents, productsServices, productServiceBundleComponents, productServiceSuppliers, productServiceTemplates, createStamp } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { catalogImportCells } from "../../../src/shared/rpc-schemas/catalog";
import { importLocationMatcher, optionalLocation, resolveLocation } from "./locations";
import { replaceProductSuppliers } from "./productCatalogLinks";
import { readSettings, requireTaxGroup } from "../local/business-settings";
import { itemTrackingMode, type TrackingMode } from "../local/stock";
import { CATALOG_ITEM_TYPES } from "../../../src/shared/vocabularies";
import { isEnumValue, type EnumValue } from "../../../src/shared/vocabulary";
import { defineHandler, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";
import { roundMoney } from "../../../src/shared/rounding";
import { findForUpsert, findLive, softDelete, updateVersioned, type HistoryCtx, recordNotFound } from "../local/entity-store";
import { DEFAULT_UNIT } from "../../../src/shared/units";
import { searchKey } from "../../../src/shared/search";

type Product = typeof productsServices.$inferSelect;
/** What a catalog item takes from its template: a starter template or one of the owner's own. */
type Template = Pick<
  typeof productServiceTemplates.$inferSelect,
  | "publicId"
  | "categoryCode"
  | "categoryLabel"
  | "templateName"
  | "sectorCode"
  | "itemType"
  | "unitLabel"
  | "description"
>;

/** What a catalog item is made of: other entries (a bundle), stock items (made in house), or nothing. */
const compositionOf = (itemType: string, { isMadeInHouse, inventoryItemId }: Pick<Product, "isMadeInHouse" | "inventoryItemId">) =>
  itemType === "bundle" ? ("bundle" as const) : isMadeInHouse ? ("inventory_components" as const) : inventoryItemId ? ("linked_inventory" as const) : ("none" as const);

/** The owner's choice of item type; anything else reads as a product. */
const itemTypeOf = (value: unknown) => (isEnumValue(CATALOG_ITEM_TYPES, value) ? value : "product");
const money = (v: unknown, currency?: string | null, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? roundMoney(n, currency) : f;
};

// shortcut: every business file offers the Greek starter catalog, whatever its
// country; offer it with the Greek preset only.
// Each NACE class has one template, so its id comes from the class code.
const STARTER_TEMPLATES: Template[] = starterCatalog
  .map((row) => {
    const sector = naceSectionOf(row.categoryCode);
    return {
      publicId: `TPL-NACE${row.categoryCode}`,
      categoryCode: row.categoryCode,
      categoryLabel: row.categoryLabel,
      templateName: row.templateName,
      sectorCode: sector,
      itemType: itemTypeOf(row.itemType),
      unitLabel: row.unitLabel,
      description: null,
    };
  })
  .sort((l, r) => l.categoryLabel.localeCompare(r.categoryLabel) || l.templateName.localeCompare(r.templateName));
const STARTER_BY_ID = new Map(STARTER_TEMPLATES.map((t) => [t.publicId, t]));

async function getTemplate(db: Db, publicId: string): Promise<Template | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const starter = STARTER_BY_ID.get(norm);
  if (starter) return starter;
  return findLive(db, productServiceTemplates, norm);
}
async function getProduct(db: Db, publicId: string): Promise<Product | null> {
  return findLive(db, productsServices, publicId);
}

function mapTemplate(t: Template) {
  return {
    id: t.publicId,
    categoryCode: t.categoryCode,
    categoryLabel: t.categoryLabel,
    templateName: t.templateName,
    sectorCode: t.sectorCode ?? null,
    itemType: itemTypeOf(t.itemType),
    unitLabel: t.unitLabel ?? DEFAULT_UNIT,
    description: t.description ?? undefined,
  };
}

/** What a catalog item's response counts and derives from its links (listCatalogItems reads them for every item at once). */
type ProductLinks = {
  supplierCount: number;
  /** The primary supplier link's cost, else the first one's. */
  costPrice: number | null;
  componentCount: number;
  /** The tracking modes of the serial- or lot-tracked stock items a sale of it takes. */
  trackedModes: TrackingMode[];
  /** The barcode of the stock item it is sold from: a catalog item has none of its own. */
  barcode: string | null;
};

/** A catalog item as every catalog read and save returns it. */
function productResponse(item: Product, links: ProductLinks) {
  const itemType = itemTypeOf(item.itemType);
  return {
    id: item.publicId,
    templateId: item.templateId,
    customName: item.customName,
    defaultPrice: item.defaultPrice ?? 0,
    costPrice: links.costPrice,
    taxGroupId: item.taxGroupId ?? null,
    itemType,
    unitLabel: item.unitLabel ?? DEFAULT_UNIT,
    isActive: item.isActive !== false,
    isAppointmentTopic: item.isAppointmentTopic !== false,
    appointmentDurationMinutes: item.appointmentDurationMinutes ?? null,
    locationId: item.locationId ?? null,
    notes: item.notes ?? null,
    version: item.version,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    categoryCode: item.categoryCode ?? "",
    categoryLabel: item.categoryLabel ?? "",
    templateName: item.templateName ?? "",
    isMadeInHouse: Boolean(item.isMadeInHouse),
    supplierCount: links.supplierCount,
    inventoryItemId: item.inventoryItemId ?? null,
    barcode: links.barcode,
    compositionType: compositionOf(itemType, item),
    componentCount: links.componentCount,
    // Whether a sale line of it names serials or lots: the one tracked item it takes, if exactly one.
    trackingMode: itemType === "product" && links.trackedModes.length === 1 ? links.trackedModes[0] : null,
  };
}

/** The supplier cost a product shows: the primary link's, else the first live link's with a cost. */
function costOf(links: Array<typeof productServiceSuppliers.$inferSelect>): number | null {
  const priced = links.filter((l) => l.deletedAt == null && l.costPrice != null);
  const link = priced.find((l) => l.isPrimary) ?? priced[0];
  return link ? Number(link.costPrice) : null;
}

/** The stock items a sale of the product takes: its components' when it is made in house, else the one it is sold from. */
const stockItemsOf = (item: Product, components: ReadonlyArray<{ inventoryItemId: string }>) =>
  item.isMadeInHouse ? components.map((c) => c.inventoryItemId) : item.inventoryItemId ? [item.inventoryItemId] : [];

async function mapProduct(db: Db, item: Product) {
  const [supplierLinks, invComponents, bundleComponents] = await Promise.all([
    db.select().from(productServiceSuppliers).where(eq(productServiceSuppliers.productServiceId, item.publicId)),
    db.select().from(productInventoryComponents).where(eq(productInventoryComponents.productServiceId, item.publicId)),
    db.select().from(productServiceBundleComponents).where(eq(productServiceBundleComponents.parentProductServiceId, item.publicId)),
  ]);
  const liveComponents = invComponents.filter((c) => c.deletedAt == null);
  const taken = stockItemsOf(item, liveComponents);
  const componentItems = taken.length === 0 ? [] : await db.select().from(inventoryItems).where(inArray(inventoryItems.publicId, taken));
  const byId = new Map(componentItems.map((i) => [i.publicId, i]));
  return productResponse(item, {
    supplierCount: supplierLinks.filter((l) => l.deletedAt == null).length,
    costPrice: costOf(supplierLinks),
    componentCount: itemTypeOf(item.itemType) === "bundle"
      ? bundleComponents.filter((c) => c.deletedAt == null).length
      : liveComponents.length,
    trackedModes: taken.flatMap((id) => itemTrackingMode(byId.get(id) ?? {}) ?? []),
    barcode: byId.get(item.inventoryItemId ?? "")?.barcode ?? null,
  });
}

/** The template a manual item with this code and name reuses: a starter template or an earlier one of the owner's. */
async function findManualTemplate(db: Db, categoryCode: string | null, templateName: string) {
  const starter = STARTER_TEMPLATES.find((t) => t.categoryCode === categoryCode && t.templateName === templateName);
  if (starter) return starter;
  const [dup] = await db.select().from(productServiceTemplates).where(and(
    eq(productServiceTemplates.templateName, templateName),
    categoryCode == null ? isNull(productServiceTemplates.categoryCode) : eq(productServiceTemplates.categoryCode, categoryCode),
    isNull(productServiceTemplates.deletedAt),
  )).limit(1);
  return dup ?? null;
}

/** Whether a live catalog item already uses this template: a template is added to the catalog once. */
async function templateInCatalog(db: Db, templateId: string) {
  const rows = await db.select({ id: productsServices.id }).from(productsServices).where(and(
    eq(productsServices.templateId, templateId),
    isNull(productsServices.deletedAt),
  )).limit(1);
  return rows.length > 0;
}

/**
 * The owner's own template for a manual item: its name, with an optional
 * classification code and label. A starter template or an earlier one of the
 * owner's with the same code and name is reused.
 */
async function createManualTemplate(db: Db, mt: Record<string, any>): Promise<Template> {
  const categoryCode = toOptionalString(mt.categoryCode) ?? null;
  const templateName = String(mt.templateName ?? "").trim();
  if (!templateName) throw new HttpError(400, "Manual template requires a name");
  const existing = await findManualTemplate(db, categoryCode, templateName);
  if (existing) return existing;

  const sector = naceSectionOf(categoryCode);
  // A starter template's id (TPL-NACE…) is never in the table, so a drawn id skips those too.
  let publicId = allocatePublicId(db, "productServiceTemplates");
  while (STARTER_BY_ID.has(publicId)) publicId = allocatePublicId(db, "productServiceTemplates");
  const now = Date.now();
  const [saved] = await db.insert(productServiceTemplates).values({
    publicId,
    categoryCode,
    categoryLabel: toOptionalString(mt.categoryLabel) ?? null,
    templateName,
    sectorCode: sector,
    itemType: itemTypeOf(mt.itemType),
    unitLabel: toOptionalString(mt.unitLabel) ?? DEFAULT_UNIT,
    description: toOptionalString(mt.description),
    ...createStamp(now),
  }).returning();
  return saved!;
}

/** What a catalog item save stores from its arguments, its template and the owner's item type. */
function catalogFields(args: Record<string, any>, template: Template, itemType: EnumValue<typeof CATALOG_ITEM_TYPES>, currency: string) {
  return {
    templateId: template.publicId,
    customName: String(args.customName ?? "").trim(),
    defaultPrice: money(args.defaultPrice, currency, 0),
    itemType,
    unitLabel: toOptionalString(args.unitLabel) ?? template.unitLabel ?? DEFAULT_UNIT,
    isActive: args.isActive === undefined ? true : Boolean(args.isActive),
    isAppointmentTopic: args.isAppointmentTopic === undefined ? true : Boolean(args.isAppointmentTopic),
    // Any appointment topic is booked for a length of time, whatever its type.
    appointmentDurationMinutes: args.appointmentDurationMinutes ?? null,
    // Only a product is made from inventory components.
    isMadeInHouse: itemType === "product" && Boolean(args.isMadeInHouse),
    notes: toOptionalString(args.notes),
    categoryCode: template.categoryCode,
    categoryLabel: template.categoryLabel,
    templateName: template.templateName,
  };
}

const listTemplates = defineHandler("catalog.listTemplates", async ({ args }) => {
  const q = searchKey(args.query ?? "");
  // A type or a sector is one value or several (the page's multi-select filters); none means all.
  const types = [args.type ?? []].flat() as string[];
  const sectors = ([args.sector ?? []].flat() as string[]).flatMap((code) => normalizeNaceSection(code) ?? []);
  return STARTER_TEMPLATES.filter(
    (t) =>
      (types.length === 0 || types.includes(t.itemType ?? "")) &&
      (sectors.length === 0 || sectors.some((code) => code === t.sectorCode)) &&
      (!q || searchKey([t.templateName, t.categoryLabel, t.categoryCode].join(" ")).includes(q)),
  )
    .slice(0, args.limit ?? RECENT_LIST_DEFAULT.templates)
    .map(mapTemplate);
});

export const listCatalogItems = defineHandler("catalog.listCatalogItems", async ({ db }) => {
  const [items, supplierLinks, invComponents, bundleComponents, invItems] = await Promise.all([
    db.select().from(productsServices),
    db.select().from(productServiceSuppliers),
    db.select().from(productInventoryComponents),
    db.select().from(productServiceBundleComponents),
    db.select().from(inventoryItems),
  ]);
  const active = items
    .filter((i) => i.deletedAt == null)
    .sort((l, r) => {
      const la = l.isActive !== false ? 1 : 0;
      const ra = r.isActive !== false ? 1 : 0;
      return la !== ra ? ra - la : l.customName.localeCompare(r.customName);
    });
  const invByPublic = new Map(invItems.map((i) => [i.publicId, i]));
  const linksOf = new Map<string, Array<typeof productServiceSuppliers.$inferSelect>>();
  for (const l of supplierLinks) {
    if (l.deletedAt == null) linksOf.set(l.productServiceId, [...(linksOf.get(l.productServiceId) ?? []), l]);
  }
  const componentsOf = new Map<string, typeof invComponents>();
  for (const c of invComponents) {
    if (c.deletedAt == null) componentsOf.set(c.productServiceId, [...(componentsOf.get(c.productServiceId) ?? []), c]);
  }
  const bundleCount = new Map<string, number>();
  for (const c of bundleComponents) if (c.deletedAt == null) bundleCount.set(c.parentProductServiceId, (bundleCount.get(c.parentProductServiceId) ?? 0) + 1);

  return active.map((item) =>
    productResponse(item, {
      supplierCount: linksOf.get(item.publicId)?.length ?? 0,
      costPrice: costOf(linksOf.get(item.publicId) ?? []),
      componentCount: itemTypeOf(item.itemType) === "bundle" ? bundleCount.get(item.publicId) ?? 0 : componentsOf.get(item.publicId)?.length ?? 0,
      trackedModes: stockItemsOf(item, componentsOf.get(item.publicId) ?? []).flatMap((id) => itemTrackingMode(invByPublic.get(id) ?? {}) ?? []),
      barcode: invByPublic.get(item.inventoryItemId ?? "")?.barcode ?? null,
    }),
  );
});

const getCatalogItem = defineHandler("catalog.getCatalogItem", async ({ db, args }) => {
  const item = await getProduct(db, String(args.id));
  return item ? mapProduct(db, item) : null;
});

/**
 * Creates a catalog item with fields built by `catalogFields` (the save's
 * rules) and logs it to History: a catalog save and an import row both create
 * one this way. `publicId` is the id the caller proposed, if any.
 */
async function insertCatalogItem(
  ctx: HistoryCtx,
  fields: ReturnType<typeof catalogFields> & { locationId: string; taxGroupId?: string | null },
  publicId?: string,
): Promise<Product> {
  const [saved] = await ctx.db.insert(productsServices).values({
    publicId: publicId ?? allocatePublicId(ctx.db, "productsServices"),
    ...createStamp(Date.now()),
    ...fields,
  }).returning();
  await logEntityActivity(ctx, { action: "create", entityType: "product_service", before: null, after: saved! });
  return saved!;
}

/**
 * The stock item a saved product is sold from. Only an ordinary product has one: a new choice for
 * another is refused, and the one it had goes when it stops being one. A new choice must be there; a
 * stored one that is gone goes too, so that it never blocks a save of something else.
 */
async function soldFrom(db: Db, sent: string | null | undefined, { itemType, isMadeInHouse }: Pick<Product, "itemType" | "isMadeInHouse">, existing: Product | null) {
  const had = existing?.inventoryItemId ?? null;
  const wanted = sent === undefined ? had : sent ? normalizePublicId(sent) : null;
  if (!wanted) return null;
  if (itemType !== "product" || isMadeInHouse) {
    if (wanted !== had) throw new HttpError(400, "Only a product that is not made in house is sold from a stock item");
    return null;
  }
  const item = await findLive(db, inventoryItems, wanted);
  if (!item && wanted !== had) throw recordNotFound("inventory_item", wanted);
  return item?.publicId ?? null;
}

const upsertCatalogItem = defineHandler("catalog.upsertCatalogItem", async ({ pool, session, args }) => {
  return await runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    const manualTemplate = args.manualTemplate as Record<string, any> | undefined;
    let template: Template | null = null;
    if (manualTemplate) {
      template = await createManualTemplate(tx, manualTemplate);
    } else if (args.templateId !== undefined) {
      template = await getTemplate(tx, String(args.templateId));
    }
    if (!template) {
      throw recordNotFound("catalog_template");
    }

    const existing = args.id ? await findForUpsert(tx, productsServices, args.id, expectedVersion) : null;
    // The owner's choice, else what the item or its template already says.
    const itemType = itemTypeOf(args.itemType ?? manualTemplate?.itemType ?? existing?.itemType ?? template.itemType);
    const providedLocationId =
      await optionalLocation(tx, args.locationId);
    const { currency } = await readSettings(tx);
    const fields = catalogFields(args, template, itemType, currency);
    const payload = {
      ...fields,
      inventoryItemId: await soldFrom(tx, args.inventoryItemId, fields, existing),
      ...(args.taxGroupId !== undefined ? { taxGroupId: await requireTaxGroup(tx, args.taxGroupId) } : {}),
    };

    let saved: Product;
    if (existing) {
      saved = await updateVersioned(tx, productsServices, existing, expectedVersion, {
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        isAppointmentTopic: args.isAppointmentTopic === undefined ? existing.isAppointmentTopic ?? true : Boolean(args.isAppointmentTopic),
      });
    } else {
      if (await templateInCatalog(tx, template.publicId)) throw new HttpError(409, "Template already added to catalog");

      saved = await insertCatalogItem(
        { db: tx, session, args },
        { ...payload, locationId: providedLocationId ?? (await resolveLocation(tx, undefined)) },
        args.id ? normalizePublicId(args.id) : undefined,
      );
    }

    if (existing) {
      await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "product_service", before: existing, after: saved });
    }
    if (Array.isArray(args.suppliers)) {
      await replaceProductSuppliers({ db: tx, session, args }, saved, args.suppliers);
      // A changed link bumps the item's version: answer with the item as it is now.
      saved = (await findLive(tx, productsServices, saved.publicId)) ?? saved;
    }
    return { result: await mapProduct(tx, saved) };
  });
});

const deleteCatalogItem = defineHandler("catalog.deleteCatalogItem", async ({ session, args, pool }) =>
  runMutation({ pool, args }, async ({ tx, expectedVersion }) => {
    await softDelete({ db: tx, session, args }, productsServices, {
      id: args.id,
      expectedVersion,
      entityType: "product_service",
    });
    return { result: { success: true } };
  }));

/** catalog.updateCatalogItems: a price, tax group or status on many catalog items at once. A price list's own tiers stay as they are. */
const updateCatalogItems = defineHandler("catalog.updateCatalogItems", async ({ pool, session, args }) =>
  runBulkChange({ pool, session, args }, {
    table: productsServices,
    entityType: "product_service_bulk",
    fields: async (tx) => {
      const { taxGroupId, isActive } = args.set ?? {};
      return { taxGroupId: taxGroupId ? await requireTaxGroup(tx, taxGroupId) : undefined, isActive };
    },
  }));

const IMPORT_FIELDS = ["name", "itemType", "categoryCode", "defaultPrice", "unit", "location", "notes"] as const;

/**
 * Checks every row as a manual catalog item save: a name, and the type from
 * the row's column or the owner's one choice for the file; the classification
 * code is kept as given and never changes the type. The location is the one
 * the row names, else the default. A template goes into the catalog once, so a
 * row repeating one in the file or the catalog is refused.
 */
async function checkCatalogImport(db: Db, args: Record<string, any>) {
  const location = await importLocationMatcher(db);
  const seen = new Set<string>();
  return checkRows(args as ImportRequest, IMPORT_FIELDS, catalogImportCells, async (values) => {
    if (!values.name) throw new FieldError("name", "Name is required");
    const typed = values.itemType?.toLowerCase() || undefined;
    if (typed !== undefined && typed !== "product" && typed !== "service") throw new FieldError("itemType", "Type must be product or service");
    const itemType = typed ?? args.itemType ?? undefined;
    if (!itemType) throw new FieldError("itemType", "Choose whether this item is a product or a service");
    const record = {
      name: values.name,
      itemType,
      categoryCode: values.categoryCode ?? null,
      defaultPrice: importAmount(values, "defaultPrice", "Price must be a number of 0 or more") ?? 0,
      unitLabel: values.unit ?? null,
      notes: values.notes ?? null,
      ...location(values.location),
    };
    const identity = JSON.stringify([record.categoryCode, record.name]);
    if (seen.has(identity)) throw new FieldError("name", "This item is in the file more than once");
    seen.add(identity);
    const template = await findManualTemplate(db, record.categoryCode, record.name);
    if (template && (await templateInCatalog(db, template.publicId))) {
      throw new FieldError("name", "This item is already in the catalog");
    }
    return record;
  });
}

/** catalog.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview = defineHandler("catalog.getImportPreview", async ({ db, args }) => {
  const { records, errors } = await checkCatalogImport(db, args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
});

/** catalog.importCatalogItems: every row as a catalog item, each in History, in one write transaction, or none. */
const importCatalogItems = defineHandler("catalog.importCatalogItems", async ({ pool, session, args }) => {
  return await runImport(
    { pool, session, args },
    {
      entityType: "catalog_import",
      check: (tx) => checkCatalogImport(tx, args),
      write: async (tx, { name, categoryCode, itemType, locationId, locationName: _shown, ...rest }) => {
        const { currency } = await readSettings(tx);
        const template = await createManualTemplate(tx, { templateName: name, categoryCode, itemType, ...rest });
        const fields = catalogFields({ customName: name, ...rest }, template, itemType, currency);
        return (await insertCatalogItem({ db: tx, session, args }, { ...fields, locationId })).publicId;
      },
    },
  );
});

export const catalogHandlers = {
  "catalog.listTemplates": listTemplates,
  "catalog.listCatalogItems": listCatalogItems,
  "catalog.getCatalogItem": getCatalogItem,
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.updateCatalogItems": updateCatalogItems,
  "catalog.deleteCatalogItem": deleteCatalogItem,
  "catalog.getImportPreview": getImportPreview,
  "catalog.importCatalogItems": importCatalogItems,
} satisfies RpcTable<RpcHandler>;
