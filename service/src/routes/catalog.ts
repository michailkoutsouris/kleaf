// The catalog of products, services and bundles on the business file. The
// owner decides whether an item is a product, a service or a bundle: the
// classification code is optional and never overrides that choice. Units are
// stored as unit codes ("pcs", "hour", …) that the UI shows in its language.
import { and, eq, isNull } from "drizzle-orm";

import starterCatalog from "../../../data/greek-starter-catalog.json";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { NACE_SECTIONS, naceSectionOf, normalizeNaceSection } from "../../../src/shared/nace";
import { toOptionalString } from "../lib/normalize";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import { guardDelete } from "../local/deleteGuard";
import { checkImportRows as checkRows, FieldError, importAmount, runImport, type ImportRequest } from "../local/imports";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import {
  inventoryItems,
  productInventoryComponents,
  productsServices,
  productServiceBundleComponents,
  productServiceSuppliers,
  productServiceTemplates,
} from "../local/schema";
import { HttpError } from "../session";
import { catalogImportCells } from "../validation/catalog";
import { importLocationMatcher, requireLocation, resolveRequiredLocation } from "./locations";
import { requireTaxGroup } from "./settings";
import { itemTrackingMode, type TrackingMode } from "./tracking";
import type { LocalRpcHandler as RpcHandler } from "./types";
import { appointmentMinutes } from "../../../src/shared/schedule";
import { roundMoney } from "../../../src/shared/tax-engine";

type Product = typeof productsServices.$inferSelect;
/** What a catalog item takes from its template: a starter template or one of the owner's own. */
type Template = Pick<
  typeof productServiceTemplates.$inferSelect,
  | "publicId"
  | "categoryCode"
  | "categoryLabel"
  | "templateName"
  | "sectorCode"
  | "sectorLabel"
  | "itemType"
  | "vatRate"
  | "unitLabel"
  | "description"
  | "isActive"
>;

const ITEM_TYPES = new Set(["product", "service", "bundle"]);
/** The owner's choice of item type; anything else reads as a product. */
const itemTypeOf = (value: unknown) => (typeof value === "string" && ITEM_TYPES.has(value) ? value : "product");
const DEFAULT_UNIT = "pcs";
const iso = (ms?: number | null) => new Date(Number(ms ?? Date.now())).toISOString();
const money = (v: unknown, f = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? roundMoney(n) : f;
};

// shortcut: every business file offers the Greek starter catalog; once setup
// asks for the business country, offer it with the Greek preset only.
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
      sectorLabel: sector && NACE_SECTIONS[sector].label,
      itemType: row.itemType,
      vatRate: 24,
      unitLabel: row.unitLabel,
      description: null,
      isActive: true,
    };
  })
  .sort((l, r) => l.categoryLabel.localeCompare(r.categoryLabel) || l.templateName.localeCompare(r.templateName));
const STARTER_BY_ID = new Map(STARTER_TEMPLATES.map((t) => [t.publicId, t]));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function publicIdExists(db: Db, table: any, orgId: string, candidate: string) {
  const rows = await db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate))).limit(1);
  return rows.length > 0;
}
async function templateExists(db: Db, candidate: string) {
  if (STARTER_BY_ID.has(candidate)) return true;
  const rows = await db.select({ id: productServiceTemplates.id }).from(productServiceTemplates)
    .where(eq(productServiceTemplates.publicId, candidate)).limit(1);
  return rows.length > 0;
}

async function getTemplate(db: Db, orgId: string, publicId: string): Promise<Template | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const starter = STARTER_BY_ID.get(norm);
  if (starter) return starter;
  const rows = await db.select().from(productServiceTemplates)
    .where(and(eq(productServiceTemplates.organizationId, orgId), eq(productServiceTemplates.publicId, norm))).limit(1);
  const t = rows[0];
  return t && t.deletedAt == null ? t : null;
}
async function getProduct(db: Db, orgId: string, publicId: string): Promise<Product | null> {
  const product = await getProductAny(db, orgId, publicId);
  return product?.deletedAt == null ? product : null;
}
async function getProductAny(db: Db, orgId: string, publicId: string): Promise<Product | null> {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(productsServices)
    .where(and(eq(productsServices.organizationId, orgId), eq(productsServices.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getInvItem(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db.select().from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, orgId), eq(inventoryItems.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}

function mapTemplate(t: Template) {
  return {
    id: t.publicId,
    categoryCode: t.categoryCode,
    categoryLabel: t.categoryLabel,
    templateName: t.templateName,
    sectorCode: t.sectorCode ?? null,
    sectorLabel: t.sectorLabel ?? null,
    itemType: itemTypeOf(t.itemType),
    vatRate: Number(t.vatRate ?? 0),
    unitLabel: t.unitLabel ?? DEFAULT_UNIT,
    description: t.description ?? undefined,
  };
}

async function mapProduct(db: Db, orgId: string, item: Product) {
  const linked = item.linkedInventoryItemId ? await getInvItem(db, orgId, item.linkedInventoryItemId) : null;
  const supplierLinks = (await db.select().from(productServiceSuppliers)
    .where(and(
      eq(productServiceSuppliers.organizationId, orgId),
      eq(productServiceSuppliers.productServiceId, item.publicId),
    ))).filter((l) => l.deletedAt == null);
  const itemType = itemTypeOf(item.itemType);
  const componentCount = itemType === "bundle"
    ? (await db.select({ id: productServiceBundleComponents.id }).from(productServiceBundleComponents)
        .where(and(
          eq(productServiceBundleComponents.organizationId, orgId),
          eq(productServiceBundleComponents.parentProductServiceId, item.publicId),
        )))
        .length
    : (await db.select().from(productInventoryComponents)
        .where(and(
          eq(productInventoryComponents.organizationId, orgId),
          eq(productInventoryComponents.productServiceId, item.publicId),
        )))
        .filter((c) => c.deletedAt == null).length;
  return {
    id: item.publicId,
    templateId: item.templatePublicId,
    customName: item.customName,
    defaultPrice: Number(item.defaultPrice ?? 0),
    vatRate: Number(item.vatRate ?? 0),
    taxGroupId: item.taxGroupId ?? null,
    itemType,
    unitLabel: item.unitLabel ?? DEFAULT_UNIT,
    isActive: item.isActive !== false,
    isPotentialSale: item.isPotentialSale !== false,
    appointmentDurationMinutes: item.appointmentDurationMinutes ?? null,
    bookableOnline: item.bookableOnline === true,
    locationId: item.locationId ?? null,
    notes: item.notes ?? null,
    version: item.version,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
    categoryCode: item.categoryCode ?? "",
    categoryLabel: item.categoryLabel ?? "",
    templateName: item.templateName ?? "",
    managedFromInventory: Boolean(item.linkedInventoryItemId),
    linkedInventoryItemId: linked ? linked.publicId : item.linkedInventoryItemPublicId ?? null,
    linkedInventoryItemName: linked ? linked.itemName : null,
    isMadeInHouse: Boolean(item.isMadeInHouse),
    supplierCount: supplierLinks.length,
    compositionType: itemType === "bundle" ? "bundle" : item.isMadeInHouse ? "inventory_components" : "none",
    componentCount,
  };
}

/** The template a manual item with this code and name reuses: a starter template or an earlier one of the owner's. */
async function findManualTemplate(db: Db, orgId: string, categoryCode: string | null, templateName: string) {
  const starter = STARTER_TEMPLATES.find((t) => t.categoryCode === categoryCode && t.templateName === templateName);
  if (starter) return starter;
  const [dup] = await db.select().from(productServiceTemplates).where(and(
    eq(productServiceTemplates.organizationId, orgId),
    eq(productServiceTemplates.templateName, templateName),
    categoryCode == null ? isNull(productServiceTemplates.categoryCode) : eq(productServiceTemplates.categoryCode, categoryCode),
    isNull(productServiceTemplates.deletedAt),
  )).limit(1);
  return dup ?? null;
}

/** Whether a live catalog item already uses this template: a template is added to the catalog once. */
async function templateInCatalog(db: Db, orgId: string, templatePublicId: string) {
  const rows = await db.select({ id: productsServices.id }).from(productsServices).where(and(
    eq(productsServices.organizationId, orgId),
    eq(productsServices.templatePublicId, templatePublicId),
    isNull(productsServices.deletedAt),
  )).limit(1);
  return rows.length > 0;
}

/**
 * The owner's own template for a manual item: its name, with an optional
 * classification code and label. A starter template or an earlier one of the
 * owner's with the same code and name is reused.
 */
async function createManualTemplate(db: Db, orgId: string, mt: Record<string, any>): Promise<Template> {
  const categoryCode = toOptionalString(mt.categoryCode) ?? null;
  const templateName = String(mt.templateName ?? "").trim();
  if (!templateName) throw new HttpError(400, "Manual template requires a name");
  const existing = await findManualTemplate(db, orgId, categoryCode, templateName);
  if (existing) return existing;

  const sector = naceSectionOf(categoryCode);
  const publicId = await allocatePublicId("productServiceTemplates", (c) => templateExists(db, c));
  const now = Date.now();
  const [saved] = await db.insert(productServiceTemplates).values({
    publicId,
    organizationId: orgId,
    categoryCode,
    categoryLabel: toOptionalString(mt.categoryLabel) ?? null,
    templateName,
    sectorCode: sector,
    sectorLabel: sector && NACE_SECTIONS[sector].label,
    itemType: itemTypeOf(mt.itemType),
    vatRate: money(mt.vatRate, 24),
    unitLabel: toOptionalString(mt.unitLabel) ?? DEFAULT_UNIT,
    description: toOptionalString(mt.description),
    isCustom: true,
    isActive: true,
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  }).returning();
  return saved!;
}

/** What a catalog item save stores from its arguments, its template and the owner's item type. */
function catalogFields(args: Record<string, any>, template: Template, itemType: string) {
  return {
    templateId: template.publicId,
    templatePublicId: template.publicId,
    customName: String(args.customName ?? "").trim(),
    defaultPrice: money(args.defaultPrice, 0),
    vatRate: money(args.vatRate, 0),
    itemType,
    unitLabel: toOptionalString(args.unitLabel) ?? template.unitLabel ?? DEFAULT_UNIT,
    isActive: args.isActive === undefined ? true : Boolean(args.isActive),
    isPotentialSale: args.isPotentialSale === undefined ? true : Boolean(args.isPotentialSale),
    appointmentDurationMinutes:
      itemType === "service" ? (appointmentMinutes(args.appointmentDurationMinutes) ?? null) : null,
    bookableOnline: itemType === "service" && args.bookableOnline === true,
    isMadeInHouse: Boolean(args.isMadeInHouse),
    notes: toOptionalString(args.notes),
    categoryCode: template.categoryCode,
    categoryLabel: template.categoryLabel,
    templateName: template.templateName,
  };
}

// ── handlers ────────────────────────────────────────────────────────────────

const listTemplates: RpcHandler = async ({ args }) => {
  const q = String(args.query ?? "").trim().toLowerCase();
  const sector = normalizeNaceSection(args.sector as string | undefined);
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 2000);
  return STARTER_TEMPLATES.filter(
    (t) =>
      (!args.type || t.itemType === args.type) &&
      (!sector || t.sectorCode === sector) &&
      (!q || [t.templateName, t.categoryLabel, t.categoryCode].join(" ").toLowerCase().includes(q)),
  )
    .slice(0, limit)
    .map(mapTemplate);
};

const listCatalogItems: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [items, supplierLinks, invComponents, bundleComponents, invItems] = await Promise.all([
    db.select().from(productsServices).where(eq(productsServices.organizationId, orgId)),
    db.select().from(productServiceSuppliers).where(eq(productServiceSuppliers.organizationId, orgId)),
    db.select().from(productInventoryComponents).where(eq(productInventoryComponents.organizationId, orgId)),
    db.select().from(productServiceBundleComponents).where(eq(productServiceBundleComponents.organizationId, orgId)),
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
  ]);
  const active = items
    .filter((i) => i.deletedAt == null)
    .sort((l, r) => {
      const la = l.isActive !== false ? 1 : 0;
      const ra = r.isActive !== false ? 1 : 0;
      return la !== ra ? ra - la : l.customName.localeCompare(r.customName);
    });
  const invByPublic = new Map(invItems.map((i) => [i.publicId, i]));
  const supCount = new Map<string, number>();
  // Buy/cost price per product: the PRIMARY supplier link wins, else the first
  // active supplier link, else (for inventory-managed items) the linked
  // inventory item's cost. Surfaced so sale/quote dialogs can show buy vs sell.
  const primaryCost = new Map<string, number>();
  const anySupplierCost = new Map<string, number>();
  for (const l of supplierLinks) {
    if (l.deletedAt != null) continue;
    supCount.set(l.productServiceId, (supCount.get(l.productServiceId) ?? 0) + 1);
    if (l.costPrice == null) continue;
    const cost = Number(l.costPrice);
    if (l.isPrimary) primaryCost.set(l.productServiceId, cost);
    if (!anySupplierCost.has(l.productServiceId)) anySupplierCost.set(l.productServiceId, cost);
  }
  const compCount = new Map<string, number>();
  // The tracking modes of each made-in-house product's serial- or lot-tracked components.
  const trackedComponents = new Map<string, TrackingMode[]>();
  for (const c of invComponents) {
    if (c.deletedAt != null) continue;
    compCount.set(c.productServiceId, (compCount.get(c.productServiceId) ?? 0) + 1);
    const mode = itemTrackingMode(invByPublic.get(c.inventoryItemId) ?? {});
    if (mode) trackedComponents.set(c.productServiceId, [...(trackedComponents.get(c.productServiceId) ?? []), mode]);
  }
  const bundleCount = new Map<string, number>();
  for (const c of bundleComponents) if (c.deletedAt == null) bundleCount.set(c.parentProductServiceId, (bundleCount.get(c.parentProductServiceId) ?? 0) + 1);

  return active.map((item) => {
    const linked = item.linkedInventoryItemId ? invByPublic.get(item.linkedInventoryItemId) : null;
    const itemType = itemTypeOf(item.itemType);
    return {
      id: item.publicId,
      templateId: item.templatePublicId,
      customName: item.customName,
      defaultPrice: Number(item.defaultPrice ?? 0),
      costPrice:
        primaryCost.get(item.publicId) ??
        anySupplierCost.get(item.publicId) ??
        (linked && linked.deletedAt == null && linked.costPrice != null
          ? Number(linked.costPrice)
          : null),
      vatRate: Number(item.vatRate ?? 0),
      taxGroupId: item.taxGroupId ?? null,
      itemType,
      unitLabel: item.unitLabel ?? DEFAULT_UNIT,
      isActive: item.isActive !== false,
      isPotentialSale: item.isPotentialSale !== false,
      appointmentDurationMinutes: item.appointmentDurationMinutes ?? null,
      bookableOnline: item.bookableOnline === true,
      notes: item.notes ?? null,
      version: item.version,
      createdAt: iso(item.createdAt),
      updatedAt: iso(item.updatedAt ?? item.createdAt),
      categoryCode: item.categoryCode ?? "",
      categoryLabel: item.categoryLabel ?? "",
      templateName: item.templateName ?? "",
      managedFromInventory: Boolean(item.linkedInventoryItemId),
      linkedInventoryItemId: linked && linked.deletedAt == null ? linked.publicId : item.linkedInventoryItemPublicId ?? null,
      linkedInventoryItemName: linked && linked.deletedAt == null ? linked.itemName : null,
      isMadeInHouse: Boolean(item.isMadeInHouse),
      supplierCount: supCount.get(item.publicId) ?? 0,
      compositionType: itemType === "bundle" ? "bundle" : item.isMadeInHouse ? "inventory_components" : "none",
      componentCount: itemType === "bundle" ? bundleCount.get(item.publicId) ?? 0 : compCount.get(item.publicId) ?? 0,
      // Whether a sale line of it names serials or lots: the one tracked item it takes, if exactly one.
      trackingMode: linked
        ? itemTrackingMode(linked)
        : item.isMadeInHouse && trackedComponents.get(item.publicId)?.length === 1
          ? trackedComponents.get(item.publicId)![0]
          : null,
    };
  });
};

/** Folds letter case and accents, so "καφες" finds "Καφές". */
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Searches the catalog by name or classification, active items first. This is
 * what an agent grant reads (spec story 131), so it never returns a cost or
 * selling price.
 */
const searchCatalog: RpcHandler = async ({ db, session, args }) => {
  const query = fold(String(args.query ?? "").trim());
  const items = await db
    .select()
    .from(productsServices)
    .where(and(eq(productsServices.organizationId, session.organizationId), isNull(productsServices.deletedAt)));
  return items
    .filter((item) => !query || fold([item.customName, item.templateName, item.categoryLabel, item.categoryCode].join(" ")).includes(query))
    .sort((l, r) => Number(r.isActive !== false) - Number(l.isActive !== false) || l.customName.localeCompare(r.customName))
    .slice(0, Number(args.limit ?? 20))
    .map((item) => ({
      id: item.publicId,
      name: item.customName,
      itemType: itemTypeOf(item.itemType),
      unit: item.unitLabel ?? DEFAULT_UNIT,
      category: item.categoryCode || item.categoryLabel ? { code: item.categoryCode || null, label: item.categoryLabel || null } : null,
      isActive: item.isActive !== false,
    }));
};

const getCatalogItem: RpcHandler = async ({ db, session, args }) => {
  const item = await getProduct(db, session.organizationId, String(args.id));
  return item ? mapProduct(db, session.organizationId, item) : null;
};

const upsertCatalogItem: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const customName = String(args.customName ?? "").trim();
  if (!customName) throw new HttpError(400, "Name is required");
  return await runOrgMutation({
    pool,
    organizationId: orgId,
    operationName: "catalog.upsertCatalogItem",
    clientMutationId: String(args.clientMutationId ?? ""),
    request: args,
    expectedVersion: args.expectedVersion,
    deviceId: args.deviceId,
    actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const manualTemplate = args.manualTemplate as Record<string, any> | undefined;
    const manualTemplateIdentity = manualTemplate
      ? `${String(manualTemplate.categoryCode ?? "").trim()}:${String(manualTemplate.templateName ?? "").trim()}`
      : null;
    if (manualTemplateIdentity) {
      await lockMutationResources(tx, [{
        table: "product_service_templates_manual",
        publicId: manualTemplateIdentity,
      }]);
    }

    let template: Template | null = null;
    if (manualTemplate) {
      template = await createManualTemplate(tx, orgId, manualTemplate);
    } else if (args.templateId !== undefined) {
      template = await getTemplate(tx, orgId, String(args.templateId));
    }
    if (!template || template.isActive === false) {
      throw new HttpError(404, "Template not found or inactive");
    }

    await lockMutationResources(tx, [
      {
        table: "products_services",
        publicId: args.id
          ? normalizePublicId(String(args.id))
          : String(args.syncId ?? args.clientMutationId),
      },
      {
        table: "products_services_template",
        publicId: `${orgId}:${template.publicId}`,
      },
    ]);
    const existing = args.id
      ? await getProductAny(tx, orgId, String(args.id))
      : null;
    if (existing?.deletedAt != null) throw new HttpError(409, "Catalog item was deleted");
    // The owner's choice, else what the item or its template already says.
    const itemType = itemTypeOf(args.itemType ?? manualTemplate?.itemType ?? existing?.itemType ?? template.itemType);
    const now = Date.now();
    const providedLocationId =
      args.locationId != null && String(args.locationId).trim() !== ""
        ? await requireLocation(tx, orgId, args.locationId)
        : undefined;
    const payload = {
      ...catalogFields(args, template, itemType),
      ...(args.taxGroupId !== undefined ? { taxGroupId: await requireTaxGroup(tx, orgId, args.taxGroupId) } : {}),
    };

    let saved: Product;
    if (existing) {
      const updated = await tx.update(productsServices).set({
        ...payload,
        ...(providedLocationId !== undefined ? { locationId: providedLocationId } : {}),
        isPotentialSale: args.isPotentialSale === undefined ? existing.isPotentialSale ?? true : Boolean(args.isPotentialSale),
        linkedInventoryItemId: existing.linkedInventoryItemId,
        linkedInventoryItemPublicId: existing.linkedInventoryItemPublicId,
        ...(args.syncId ? { syncId: args.syncId } : {}),
        version: atomicVersionIncrement(productsServices.version),
        updatedAt: now,
        updatedByUserId: userId,
      }).where(and(
        eq(productsServices.organizationId, orgId),
        eq(productsServices.publicId, existing.publicId),
        isNull(productsServices.deletedAt),
        ...(expectedVersion == null ? [] : [eq(productsServices.version, expectedVersion)]),
      )).returning();
      saved = expectedVersion == null
        ? updated[0]!
        : await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getProductAny(tx, orgId, existing.publicId),
            safeCurrent: (row) => ({
              id: row.publicId,
              customName: row.customName,
              templateId: row.templatePublicId,
              version: row.version,
              deletedAt: row.deletedAt,
            }),
          });
    } else {
      if (await templateInCatalog(tx, orgId, template.publicId)) throw new HttpError(409, "Template already added to catalog");

      const publicId = args.id
        ? normalizePublicId(String(args.id))
        : await allocatePublicId("productsServices", (candidate) =>
            publicIdExists(tx, productsServices, orgId, candidate));
      const inserted = await tx.insert(productsServices).values({
        organizationId: orgId,
        publicId,
        createdAt: now,
        locationId: providedLocationId ?? (await resolveRequiredLocation(tx, orgId, undefined)),
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
        ...payload,
      }).returning();
      saved = inserted[0]!;
    }

    const result = await mapProduct(tx, orgId, saved);
    await logEntityActivity(
      { db: tx, session, args },
      {
        action: existing ? "update" : "create",
        entityType: "product_service",
        before: existing,
        after: saved,
      },
    );
    return {
      result,
      touchedSyncIds: [String(saved.syncId ?? args.syncId ?? saved.publicId)],
      entityKinds: ["productsServices"],
    };
  });
};

const deleteCatalogItem: RpcHandler = async ({ session, args, pool }) => {
  const { organizationId: orgId, userId } = session;
  return await runOrgMutation({
    pool,
    organizationId: orgId,
    operationName: "catalog.deleteCatalogItem",
    clientMutationId: String(args.clientMutationId ?? ""),
    request: args,
    expectedVersion: args.expectedVersion,
    deviceId: args.deviceId,
    actorUserId: userId,
    policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
  }, async ({ tx, expectedVersion }) => {
    const publicId = normalizePublicId(String(args.id));
    await lockMutationResources(tx, [{ table: "products_services", publicId }]);
    const existing = await getProductAny(tx, orgId, publicId);
    if (!existing || existing.deletedAt != null) {
      if (existing && expectedVersion != null) {
        await resolveConditionalWrite({
          updated: [],
          expectedVersion,
          loadCurrent: () => getProductAny(tx, orgId, publicId),
          safeCurrent: (row) => ({
            id: row.publicId,
            customName: row.customName,
            version: row.version,
            deletedAt: row.deletedAt,
          }),
        });
      }
      throw new HttpError(404, "Catalog item not found");
    }

    const now = Date.now();
    guardDelete(
      tx,
      orgId,
      "product_service",
      publicId,
      args.cascade === true,
      { userId },
      now,
    );
    const updated = await tx.update(productsServices).set({
      deletedAt: now,
      deletedByUserId: userId,
      version: atomicVersionIncrement(productsServices.version),
      updatedAt: now,
      updatedByUserId: userId,
    }).where(and(
      eq(productsServices.organizationId, orgId),
      eq(productsServices.publicId, publicId),
      isNull(productsServices.deletedAt),
      ...(expectedVersion == null ? [] : [eq(productsServices.version, expectedVersion)]),
    )).returning();
    if (expectedVersion != null) {
      await resolveConditionalWrite({
        updated,
        expectedVersion,
        loadCurrent: () => getProductAny(tx, orgId, publicId),
        safeCurrent: (row) => ({
          id: row.publicId,
          customName: row.customName,
          version: row.version,
          deletedAt: row.deletedAt,
        }),
      });
    }
    const result = { success: true };
    await logEntityActivity(
      { db: tx, session, args },
      { action: "delete", entityType: "product_service", before: existing, after: null },
    );
    return {
      result,
      touchedSyncIds: [String(existing.syncId ?? args.syncId ?? publicId)],
      entityKinds: ["productsServices"],
    };
  });
};

/** The products & services page's read: the templates it adds from and, unless left out, the catalog. */
const getProductsServicesPageData: RpcHandler = async (ctx) => {
  const { query, type, sector, limit, includeCatalog } = ctx.args;
  const templates = (await listTemplates({ ...ctx, args: { query, type, sector, limit: limit ?? 2000 } })) as unknown[];
  const catalog = includeCatalog === false ? [] : ((await listCatalogItems(ctx)) as Array<{ isActive: boolean }>);
  const activeCatalogCount = catalog.filter((item) => item.isActive).length;
  return {
    templates,
    catalog,
    metrics: {
      catalogCount: catalog.length,
      activeCatalogCount,
      inactiveCatalogCount: catalog.length - activeCatalogCount,
      templateCount: templates.length,
    },
  };
};

// ── import from a file ──────────────────────────────────────────────────────

const IMPORT_FIELDS = ["name", "itemType", "categoryCode", "defaultPrice", "vatRate", "unit", "location", "notes"] as const;

/**
 * Checks every row as a manual catalog item save: a name, and the type from
 * the row's column or the owner's one choice for the file; the classification
 * code is kept as given and never changes the type. The location is the one
 * the row names, else the default. A template goes into the catalog once, so a
 * row repeating one in the file or the catalog is refused.
 */
async function checkCatalogImport(db: Db, orgId: string, args: Record<string, any>) {
  const location = await importLocationMatcher(db, orgId);
  const seen = new Set<string>();
  return checkRows(args as ImportRequest, IMPORT_FIELDS, catalogImportCells, async (values) => {
    if (!values.name) throw new FieldError("name", "Name is required");
    const typed = values.itemType?.toLowerCase();
    if (typed && typed !== "product" && typed !== "service") throw new FieldError("itemType", "Type must be product or service");
    const itemType: string | undefined = typed ?? args.itemType ?? undefined;
    if (!itemType) throw new FieldError("itemType", "Choose whether this item is a product or a service");
    const record = {
      name: values.name,
      itemType,
      categoryCode: values.categoryCode ?? null,
      defaultPrice: importAmount(values, "defaultPrice", "Price must be a number of 0 or more") ?? 0,
      vatRate: importAmount(values, "vatRate", "VAT rate must be a number of 0 or more") ?? 0,
      unitLabel: values.unit ?? null,
      notes: values.notes ?? null,
      ...location(values.location),
    };
    const identity = JSON.stringify([record.categoryCode, record.name]);
    if (seen.has(identity)) throw new FieldError("name", "This item is in the file more than once");
    seen.add(identity);
    const template = await findManualTemplate(db, orgId, record.categoryCode, record.name);
    if (template && (await templateInCatalog(db, orgId, template.publicId))) {
      throw new FieldError("name", "This item is already in the catalog");
    }
    return record;
  });
}

/** catalog.getImportPreview: the rows as they would be imported, and why any can't be. Writes nothing. */
const getImportPreview: RpcHandler = async ({ db, session, args }) => {
  const { records, errors } = await checkCatalogImport(db, session.organizationId, args);
  return { records: records.map(({ row, record }) => ({ row, ...record })), errors };
};

/** catalog.importCatalogItems: every row as a catalog item, each in History, in one write transaction, or none. */
const importCatalogItems: RpcHandler = async ({ pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  return await runImport(
    { pool, session, args },
    {
      operationName: "catalog.importCatalogItems",
      entityType: "catalog_import",
      entityKinds: ["productsServices"],
      check: (tx) => checkCatalogImport(tx, orgId, args),
      write: async (tx, { name, categoryCode, itemType, locationId, locationName: _shown, ...rest }) => {
        const template = await createManualTemplate(tx, orgId, { templateName: name, categoryCode, itemType, ...rest });
        const publicId = await allocatePublicId("productsServices", (candidate) =>
          publicIdExists(tx, productsServices, orgId, candidate));
        const now = Date.now();
        const [saved] = await tx.insert(productsServices).values({
          organizationId: orgId,
          publicId,
          createdAt: now,
          locationId,
          ...buildCreateSyncFields({ now, userId, syncId: publicId }),
          ...catalogFields({ customName: name, ...rest }, template, itemType),
        }).returning();
        await logEntityActivity({ db: tx, session, args }, { action: "create", entityType: "product_service", after: saved });
        return publicId;
      },
    },
  );
};

export const catalogHandlers: Record<string, RpcHandler> = {
  "pageData.getProductsServicesPageData": getProductsServicesPageData,
  "catalog.listTemplates": listTemplates,
  "catalog.listCatalogItems": listCatalogItems,
  "catalog.getCatalogItem": getCatalogItem,
  "catalog.searchCatalog": searchCatalog,
  "catalog.upsertCatalogItem": upsertCatalogItem,
  "catalog.deleteCatalogItem": deleteCatalogItem,
  "catalog.getImportPreview": getImportPreview,
  "catalog.importCatalogItems": importCatalogItems,
};

export const catalogMutations = [
  "catalog.upsertCatalogItem",
  "catalog.deleteCatalogItem",
  "catalog.importCatalogItems",
];
