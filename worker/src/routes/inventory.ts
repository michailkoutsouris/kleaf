import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { guardDeleteInTransaction } from "../lib/deleteGuard";
import { requireLocation, resolveRequiredLocation } from "./locations";
import {
  applyTrackedDecrease,
  applyTrackedIncrease,
  itemTrackingMode,
  transferTracked,
  type TrackingDetail,
} from "./tracking";
import {
  customerSaleItemStockImpacts,
  inventoryCategories,
  inventoryItems,
  inventoryItemSuppliers,
  inventoryStockCountItems,
  inventoryStockCounts,
  inventoryStockMovements,
  inventorySupplierContacts,
  inventorySuppliers,
  productInventoryComponents,
  productServiceSuppliers,
  productsServices,
  purchaseOrderItems,
  purchaseOrders,
} from "../db/schema";
import {
  allocatePublicId,
  normalizePublicId,
  safeNormalizePublicId,
} from "../lib/publicIds";
import {
  DEFAULT_CURRENCY_CODE,
  normalizeCurrencyCode,
  toOptionalString,
} from "../lib/normalize";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { logEntityActivity } from "../lib/activity";
import { runOrgMutation } from "../lib/mutation-executor";
import { queueR2CleanupIntent } from "../lib/r2-cleanup";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Supplier = typeof inventorySuppliers.$inferSelect;
type Category = typeof inventoryCategories.$inferSelect;
type Contact = typeof inventorySupplierContacts.$inferSelect;

const iso = (ms?: number | null) =>
  new Date(Number(ms ?? Date.now())).toISOString();
const supplierStatus = (isActive: boolean | null | undefined) =>
  isActive === false ? "inactive" : "active";

// FK columns hold the referenced row's publicId (see schema.ts).
// `table` is any org-scoped table exposing id/organizationId/publicId columns.
async function publicIdExists(
  db: Db,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  orgId: string,
  candidate: string,
) {
  const rows = await db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, candidate)))
    .limit(1);
  return rows.length > 0;
}

async function getSupplier(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventorySuppliers)
    .where(
      and(
        eq(inventorySuppliers.organizationId, orgId),
        eq(inventorySuppliers.publicId, norm),
      ),
    )
    .limit(1);
  const s = rows[0];
  return s && s.deletedAt == null ? s : null;
}

async function getCategory(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventoryCategories)
    .where(
      and(
        eq(inventoryCategories.organizationId, orgId),
        eq(inventoryCategories.publicId, norm),
      ),
    )
    .limit(1);
  const c = rows[0];
  return c && c.deletedAt == null ? c : null;
}

function mapContact(c: Contact) {
  return {
    id: c.publicId,
    name: c.fullName,
    role: c.role ?? undefined,
    email: c.email ?? undefined,
    phone: c.phone ?? undefined,
    mobile: c.mobile ?? undefined,
    isPrimary: Boolean(c.isPrimary),
    notes: c.notes ?? undefined,
  };
}

function supplierBase(s: Supplier) {
  return {
    id: s.publicId,
    name: s.companyName,
    legalName: s.tradeName ?? undefined,
    taxId: s.taxId ?? undefined,
    taxOffice: s.taxOffice ?? undefined,
    email: s.email ?? undefined,
    phone: s.phone ?? undefined,
    mobile: s.mobile ?? undefined,
    website: s.website ?? undefined,
    address: s.address ?? undefined,
    city: s.city ?? undefined,
    postalCode: s.postalCode ?? undefined,
    country: s.country ?? undefined,
    status: supplierStatus(s.isActive),
    supplierType: s.supplierType ?? "wholesaler",
    paymentTerms: s.paymentTerms ?? "net_30",
    paymentMethod: s.paymentMethod ?? "bank_transfer",
    creditLimit: s.creditLimit ?? undefined,
    currency: normalizeCurrencyCode(s.currency) || DEFAULT_CURRENCY_CODE,
    bankName: s.bankName ?? undefined,
    bankIban: s.bankIban ?? undefined,
    rating: s.rating ?? undefined,
    notes: s.notes ?? undefined,
    createdAt: iso(s.createdAt),
    updatedAt: iso(s.updatedAt ?? s.createdAt),
  };
}

// Full supplier — used for get/upsert. Counts come from narrow filtered
// SELECTs; this must never load whole org tables to derive three numbers.
async function mapSupplier(
  db: Db,
  s: Supplier,
  opts?: { includeContacts?: boolean },
) {
  const [items, orders, productLinks] = await Promise.all([
    db
      .select({ id: inventoryItems.id, deletedAt: inventoryItems.deletedAt })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.organizationId, s.organizationId),
          eq(inventoryItems.primarySupplierId, s.publicId),
        ),
      ),
    db
      .select({
        id: purchaseOrders.id,
        deletedAt: purchaseOrders.deletedAt,
        status: purchaseOrders.status,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, s.organizationId),
          eq(purchaseOrders.supplierId, s.publicId),
        ),
      ),
    db
      .select({
        id: productServiceSuppliers.id,
        deletedAt: productServiceSuppliers.deletedAt,
      })
      .from(productServiceSuppliers)
      .where(eq(productServiceSuppliers.supplierId, s.publicId)),
  ]);

  let contacts: ReturnType<typeof mapContact>[] | undefined;
  if (opts?.includeContacts) {
    const rows = await db
      .select()
      .from(inventorySupplierContacts)
      .where(eq(inventorySupplierContacts.supplierId, s.publicId));
    contacts = rows
      .filter((c) => c.deletedAt == null)
      .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false))
      .map(mapContact);
  }

  return {
    ...supplierBase(s),
    avatarUrl: s.avatarKey ? `/api/files/${s.avatarKey}` : null,
    contacts,
    itemCount: items.filter((i) => i.deletedAt == null).length,
    productCount: productLinks.filter((l) => l.deletedAt == null).length,
    openOrderCount: orders.filter(
      (o) =>
        o.deletedAt == null &&
        !["cancelled", "closed"].includes(o.status ?? ""),
    ).length,
  };
}

// ── suppliers ───────────────────────────────────────────────────────────────

const listInventorySuppliers: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const q = String(args.q ?? "").trim().toLowerCase();
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 500)), 1), 500);

  const [allSuppliers, items, orders, productLinks] = await Promise.all([
    db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, orgId)),
    db.select().from(productServiceSuppliers).where(eq(productServiceSuppliers.organizationId, orgId)),
  ]);

  let suppliers = allSuppliers.filter((s) => s.deletedAt == null);
  if (args.status) {
    const wantActive = args.status === "active";
    suppliers = suppliers.filter((s) => (s.isActive !== false) === wantActive);
  }
  if (q) {
    suppliers = suppliers.filter((s) =>
      [s.publicId, s.companyName, s.taxId, s.email]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }

  const page = suppliers
    .sort((l, r) => l.companyName.localeCompare(r.companyName))
    .slice(0, limit);

  const counts = (publicId: string) => ({
    itemCount: items.filter(
      (i) => i.deletedAt == null && i.primarySupplierId === publicId,
    ).length,
    productCount: productLinks.filter(
      (l) => l.deletedAt == null && l.supplierId === publicId,
    ).length,
    openOrderCount: orders.filter(
      (o) =>
        o.deletedAt == null &&
        o.supplierId === publicId &&
        !["cancelled", "closed"].includes(o.status ?? ""),
    ).length,
  });

  return page.map((s) => ({
    ...supplierBase(s),
    avatarUrl: null,
    ...counts(s.publicId),
  }));
};

// Server-paginated suppliers (cursor = numeric offset) — mirrors Convex .paginate().
const listInventorySuppliersPage: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const search = String(args.search ?? "").trim().toLowerCase();
  const sortField = String(args.sortField ?? "name");
  const sortOrder = args.sortOrder === "desc" ? "desc" : "asc";
  const paginationOpts = (args.paginationOpts ?? {}) as { numItems?: number; cursor?: string | null };
  const numItems = Math.min(Math.max(Math.trunc(Number(paginationOpts.numItems ?? 25)), 1), 200);
  const offset = Math.max(0, Math.trunc(Number(paginationOpts.cursor ?? 0)) || 0);

  const [allSuppliers, items, orders, productLinks] = await Promise.all([
    db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(purchaseOrders).where(eq(purchaseOrders.organizationId, orgId)),
    db.select().from(productServiceSuppliers).where(eq(productServiceSuppliers.organizationId, orgId)),
  ]);

  const counts = (publicId: string) => ({
    itemCount: items.filter((i) => i.deletedAt == null && i.primarySupplierId === publicId).length,
    productCount: productLinks.filter((l) => l.deletedAt == null && l.supplierId === publicId).length,
    openOrderCount: orders.filter(
      (o) => o.deletedAt == null && o.supplierId === publicId && !["cancelled", "closed"].includes(o.status ?? ""),
    ).length,
  });

  let mapped = allSuppliers
    .filter((s) => s.deletedAt == null)
    .map((s) => ({ ...supplierBase(s), avatarUrl: s.avatarKey ? `/api/files/${s.avatarKey}` : null, ...counts(s.publicId) }));

  if (args.status) {
    const isActive = args.status === "active";
    mapped = mapped.filter((s) => (s.status !== "inactive") === isActive);
  }
  if (args.supplierType) mapped = mapped.filter((s) => s.supplierType === args.supplierType);
  if (args.ratingMin !== undefined) mapped = mapped.filter((s) => Number(s.rating ?? 0) >= Number(args.ratingMin));
  if (search) {
    mapped = mapped.filter((s) =>
      [s.id, s.name, s.legalName, s.taxId, s.email].filter(Boolean).join(" ").toLowerCase().includes(search),
    );
  }

  const sortVal = (s: (typeof mapped)[number]) =>
    sortField === "id" ? s.id
      : sortField === "supplierType" ? s.supplierType
      : sortField === "rating" ? Number(s.rating ?? 0)
      : sortField === "openOrders" || sortField === "openOrderCount" ? Number(s.openOrderCount ?? 0)
      : s.name;
  mapped.sort((l, r) => {
    const lv = sortVal(l);
    const rv = sortVal(r);
    const cmp = typeof lv === "number" && typeof rv === "number" ? lv - rv : String(lv).localeCompare(String(rv));
    return sortOrder === "desc" ? -cmp : cmp;
  });

  const page = mapped.slice(offset, offset + numItems);
  const nextOffset = offset + page.length;
  const isDone = nextOffset >= mapped.length;
  return { page, isDone, continueCursor: isDone ? "" : String(nextOffset) };
};

const updateInventorySupplierAvatar: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const nextKey = args.storageId ? String(args.storageId) : null;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.updateInventorySupplierAvatar",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: [{
            kind: "r2.deleteSupersededObject",
            delivery: "transactional-outbox",
          }],
        },
      },
      async ({ tx, expectedVersion, clientMutationId }) => {
        const publicId = normalizePublicId(String(args.id));
        await lockMutationResources(tx, [{ table: "inventory_suppliers", publicId }]);
        const supplier = await getSupplier(tx, organizationId, publicId);
        if (!supplier) throw new HttpError(404, "Supplier not found");
        const updatedRows = await tx.update(inventorySuppliers).set({
          avatarKey: nextKey,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySuppliers.version),
        }).where(and(
          eq(inventorySuppliers.organizationId, organizationId),
          eq(inventorySuppliers.id, supplier.id),
          isNull(inventorySuppliers.deletedAt),
          ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: updatedRows,
            expectedVersion,
            loadCurrent: () => getSupplier(tx, organizationId, publicId),
            safeCurrent: (current) => ({ id: current.publicId, avatarKey: current.avatarKey, version: current.version }),
          });
        }
        if (supplier.avatarKey && supplier.avatarKey !== nextKey) {
          await queueR2CleanupIntent(tx, {
            scopeType: "organization",
            scopeId: organizationId,
            objectKey: supplier.avatarKey,
            clientMutationId: `${clientMutationId}:r2-cleanup`,
            actorUserId: userId,
          });
        }
        const updated = (await getSupplier(tx, organizationId, publicId))!;
        return {
          result: await mapSupplier(tx, updated, { includeContacts: true }),
          touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
          entityKinds: ["inventorySuppliers", ...(supplier.avatarKey && supplier.avatarKey !== nextKey ? ["externalIntents"] : [])],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const listCoreSuppliers: RpcHandler = async ({ db, session }) => {
  const rows = await db
    .select()
    .from(inventorySuppliers)
    .where(
      and(
        eq(inventorySuppliers.organizationId, session.organizationId),
        isNull(inventorySuppliers.deletedAt),
      ),
    );
  return rows
    .sort((l, r) => l.companyName.localeCompare(r.companyName))
    .map((s) => ({
      id: s.publicId,
      name: s.companyName,
      taxId: s.taxId ?? "",
      phone: s.phone ?? undefined,
      email: s.email ?? undefined,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt ?? s.createdAt,
      version: s.version ?? 1,
    }));
};

const getInventorySupplier: RpcHandler = async ({ db, session, args }) => {
  const s = await getSupplier(db, session.organizationId, String(args.id));
  if (!s) return null;
  return mapSupplier(db, s, { includeContacts: true });
};

const upsertInventorySupplier: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Supplier name is required");
  const payload = {
    companyName: name,
    tradeName: toOptionalString(args.legalName),
    taxId: toOptionalString(args.taxId),
    taxOffice: toOptionalString(args.taxOffice),
    email: toOptionalString(args.email),
    phone: toOptionalString(args.phone),
    mobile: toOptionalString(args.mobile),
    website: toOptionalString(args.website),
    address: toOptionalString(args.address),
    city: toOptionalString(args.city),
    postalCode: toOptionalString(args.postalCode),
    country: toOptionalString(args.country),
    supplierType: toOptionalString(args.supplierType) ?? "wholesaler",
    paymentTerms: toOptionalString(args.paymentTerms) ?? "net_30",
    paymentMethod: toOptionalString(args.paymentMethod) ?? "bank_transfer",
    creditLimit: args.creditLimit ?? null,
    currency: normalizeCurrencyCode(args.currency),
    bankName: toOptionalString(args.bankName),
    bankIban: toOptionalString(args.bankIban),
    rating: args.rating ?? null,
    notes: toOptionalString(args.notes),
    isActive: args.status !== "inactive",
  };
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.upsertInventorySupplier",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: args.id ? "optional" : "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
        await lockMutationResources(tx, [{
          table: "inventory_suppliers",
          publicId: requestedId ?? String(args.syncId ?? args.clientMutationId),
        }]);
        const existingSupplier = requestedId
          ? await getSupplier(tx, organizationId, requestedId)
          : null;
        const publicId = existingSupplier?.publicId ?? requestedId ?? await allocatePublicId(
          "inventorySuppliers",
          (candidate) => publicIdExists(tx, inventorySuppliers, organizationId, candidate),
        );
        const now = Date.now();
        if (existingSupplier) {
          const updated = await tx.update(inventorySuppliers).set({
            ...payload,
            deletedAt: null,
            deletedByUserId: null,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventorySuppliers.version),
          }).where(and(
            eq(inventorySuppliers.organizationId, organizationId),
            eq(inventorySuppliers.id, existingSupplier.id),
            isNull(inventorySuppliers.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getSupplier(tx, organizationId, publicId),
              safeCurrent: (current) => ({ id: current.publicId, name: current.companyName, version: current.version }),
            });
          }
        } else {
          await tx.insert(inventorySuppliers).values({
            organizationId,
            publicId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
            ...payload,
          });
        }
        if (Array.isArray(args.contacts)) {
          const contacts = await tx.select().from(inventorySupplierContacts).where(and(
            eq(inventorySupplierContacts.organizationId, organizationId),
            eq(inventorySupplierContacts.supplierId, publicId),
          ));
          await lockMutationResources(tx, contacts.map((contact) => ({
            table: "inventory_supplier_contacts",
            publicId: contact.publicId,
          })));
          await tx.update(inventorySupplierContacts).set({
            deletedAt: now,
            deletedByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventorySupplierContacts.version),
          }).where(and(
            eq(inventorySupplierContacts.organizationId, organizationId),
            eq(inventorySupplierContacts.supplierId, publicId),
            isNull(inventorySupplierContacts.deletedAt),
          ));
          for (const contact of args.contacts) {
            const contactName = String(contact?.name ?? "").trim();
            if (!contactName) continue;
            const contactPublicId = await allocatePublicId(
              "inventorySupplierContacts",
              (candidate) => publicIdExists(tx, inventorySupplierContacts, organizationId, candidate),
            );
            await tx.insert(inventorySupplierContacts).values({
              organizationId,
              publicId: contactPublicId,
              supplierId: publicId,
              fullName: contactName,
              role: toOptionalString(contact.role),
              email: toOptionalString(contact.email),
              phone: toOptionalString(contact.phone),
              mobile: toOptionalString(contact.mobile),
              isPrimary: Boolean(contact.isPrimary),
              notes: toOptionalString(contact.notes),
              createdAt: now,
              ...buildCreateSyncFields({ now, userId }),
            });
          }
        }
        const supplier = await getSupplier(tx, organizationId, publicId);
        if (!supplier) throw new HttpError(500, "Supplier could not be saved");
        const result = await mapSupplier(tx, supplier, { includeContacts: true });
        await logEntityActivity(
          { db: tx, session, args },
          existingSupplier
            ? { action: "update", entityType: "inventory_supplier", before: existingSupplier, after: supplier }
            : { action: "create", entityType: "inventory_supplier", before: null, after: supplier },
        );
        return {
          result,
          touchedSyncIds: [String(supplier.syncId ?? args.syncId ?? supplier.publicId)],
          entityKinds: ["inventorySuppliers", "inventorySupplierContacts"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteInventorySupplier: RpcHandler = async ({ session, args, pool, env }) => {
  const { organizationId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    const publicId = normalizePublicId(String(args.id));
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.deleteInventorySupplier",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [{ table: "inventory_suppliers", publicId }]);
        const supplier = await getSupplier(tx, organizationId, publicId);
        if (!supplier) throw new HttpError(404, "Supplier not found");
        const now = Date.now();
        await guardDeleteInTransaction(
          tx,
          organizationId,
          "inventory_supplier",
          supplier.publicId,
          args.cascade === true,
          { userId },
          now,
        );
        const contacts = await tx.select().from(inventorySupplierContacts).where(and(
          eq(inventorySupplierContacts.organizationId, organizationId),
          eq(inventorySupplierContacts.supplierId, supplier.publicId),
        ));
        await lockMutationResources(tx, contacts.map((contact) => ({ table: "inventory_supplier_contacts", publicId: contact.publicId })));
        await tx.update(inventorySupplierContacts).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySupplierContacts.version),
        }).where(and(
          eq(inventorySupplierContacts.organizationId, organizationId),
          eq(inventorySupplierContacts.supplierId, supplier.publicId),
          isNull(inventorySupplierContacts.deletedAt),
        ));
        const deleted = await tx.update(inventorySuppliers).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySuppliers.version),
        }).where(and(
          eq(inventorySuppliers.organizationId, organizationId),
          eq(inventorySuppliers.id, supplier.id),
          isNull(inventorySuppliers.deletedAt),
          ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: async () => (await tx.select().from(inventorySuppliers).where(and(
              eq(inventorySuppliers.organizationId, organizationId),
              eq(inventorySuppliers.publicId, publicId),
            )).limit(1))[0] ?? null,
            safeCurrent: (current) => ({ id: current.publicId, version: current.version, deletedAt: current.deletedAt }),
          });
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "delete", entityType: "inventory_supplier", before: supplier, after: null },
        );
        return {
          result: { success: true },
          touchedSyncIds: [String(supplier.syncId ?? args.syncId ?? supplier.publicId)],
          entityKinds: ["inventorySuppliers", "inventorySupplierContacts"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

// ── categories ──────────────────────────────────────────────────────────────

async function mapCategory(db: Db, c: Category) {
  const items = await db
    .select()
    .from(inventoryItems)
    .where(eq(inventoryItems.organizationId, c.organizationId));
  return {
    id: c.publicId,
    name: c.name,
    description: c.description ?? undefined,
    parentId: c.parentCategoryId ?? undefined,
    sortOrder: Number(c.sortOrder ?? 0),
    itemCount: items.filter(
      (i) => i.deletedAt == null && i.categoryId === c.publicId,
    ).length,
  };
}

const listInventoryCategories: RpcHandler = async ({ db, session }) => {
  const orgId = session.organizationId;
  const [cats, items] = await Promise.all([
    db.select().from(inventoryCategories).where(eq(inventoryCategories.organizationId, orgId)),
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
  ]);
  const active = cats.filter((c) => c.deletedAt == null);
  const itemCount = (publicId: string) =>
    items.filter((i) => i.deletedAt == null && i.categoryId === publicId).length;
  return active
    .map((c) => ({
      id: c.publicId,
      name: c.name,
      description: c.description ?? undefined,
      parentId: c.parentCategoryId ?? undefined,
      sortOrder: Number(c.sortOrder ?? 0),
      itemCount: itemCount(c.publicId),
    }))
    .sort((l, r) =>
      l.sortOrder !== r.sortOrder
        ? l.sortOrder - r.sortOrder
        : l.name.localeCompare(r.name),
    );
};

const upsertInventoryCategory: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const name = String(args.name ?? "").trim();
  if (!name) throw new HttpError(400, "Category name is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.upsertInventoryCategory",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: args.id ? "optional" : "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
        const parentId = args.parentId ? normalizePublicId(String(args.parentId)) : null;
        await lockMutationResources(tx, [
          { table: "inventory_categories", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
          ...(parentId ? [{ table: "inventory_categories", publicId: parentId }] : []),
        ]);
        const parent = parentId ? await getCategory(tx, organizationId, parentId) : null;
        if (parentId && !parent) throw new HttpError(404, "Parent category not found");
        if (requestedId && parent?.publicId === requestedId) {
          throw new HttpError(409, "A category cannot be its own parent");
        }
        const payload = {
          name,
          description: toOptionalString(args.description),
          parentCategoryId: parent?.publicId ?? null,
          sortOrder: Number(args.sortOrder ?? 0),
          isActive: true as const,
        };
        const existingCategory = requestedId
          ? await getCategory(tx, organizationId, requestedId)
          : null;
        const publicId = existingCategory?.publicId ?? requestedId ?? await allocatePublicId(
          "inventoryCategories",
          (candidate) => publicIdExists(tx, inventoryCategories, organizationId, candidate),
        );
        if (existingCategory) {
          const updated = await tx.update(inventoryCategories).set({
            ...payload,
            deletedAt: null,
            deletedByUserId: null,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: Date.now(),
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryCategories.version),
          }).where(and(
            eq(inventoryCategories.organizationId, organizationId),
            eq(inventoryCategories.id, existingCategory.id),
            isNull(inventoryCategories.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventoryCategories.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getCategory(tx, organizationId, publicId),
              safeCurrent: (current) => ({ id: current.publicId, name: current.name, version: current.version }),
            });
          }
        } else {
          const now = Date.now();
          await tx.insert(inventoryCategories).values({
            organizationId,
            publicId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
            ...payload,
          });
        }
        const category = await getCategory(tx, organizationId, publicId);
        if (!category) throw new HttpError(500, "Category could not be saved");
        const result = await mapCategory(tx, category);
        await logEntityActivity(
          { db: tx, session, args },
          existingCategory
            ? { action: "update", entityType: "inventory_category", before: existingCategory, after: category }
            : { action: "create", entityType: "inventory_category", before: null, after: category },
        );
        return {
          result,
          touchedSyncIds: [String(category.syncId ?? args.syncId ?? category.publicId)],
          entityKinds: ["inventoryCategories"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteInventoryCategory: RpcHandler = async ({ session, args, pool, env }) => {
  const { organizationId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.deleteInventoryCategory",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        const publicId = normalizePublicId(String(args.id));
        await lockMutationResources(tx, [{ table: "inventory_categories", publicId }]);
        const category = await getCategory(tx, organizationId, publicId);
        if (!category) throw new HttpError(404, "Category not found");
        const now = Date.now();
        await guardDeleteInTransaction(
          tx,
          organizationId,
          "inventory_category",
          category.publicId,
          args.cascade === true,
          { userId },
          now,
        );
        const deleted = await tx.update(inventoryCategories).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryCategories.version),
        }).where(and(
          eq(inventoryCategories.organizationId, organizationId),
          eq(inventoryCategories.id, category.id),
          isNull(inventoryCategories.deletedAt),
          ...(expectedVersion == null ? [] : [eq(inventoryCategories.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: async () => (await tx.select().from(inventoryCategories).where(and(
              eq(inventoryCategories.organizationId, organizationId),
              eq(inventoryCategories.publicId, publicId),
            )).limit(1))[0] ?? null,
            safeCurrent: (current) => ({ id: current.publicId, name: current.name, version: current.version, deletedAt: current.deletedAt }),
          });
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "delete", entityType: "inventory_category", before: category, after: null },
        );
        return {
          result: { success: true },
          touchedSyncIds: [String(category.syncId ?? args.syncId ?? category.publicId)],
          entityKinds: ["inventoryCategories", "inventoryItems"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

// ── items + stock ─────────────────────────────────────────────────────────

type Item = typeof inventoryItems.$inferSelect;
type Movement = typeof inventoryStockMovements.$inferSelect;
type Count = typeof inventoryStockCounts.$inferSelect;
type CountItem = typeof inventoryStockCountItems.$inferSelect;

const sanitizeMoney = (v: unknown, f = 0) => {
  const n = Number(v);
  return Math.round((Number.isFinite(n) ? n : f) * 100) / 100;
};
const sanitizeQuantity = (v: unknown, f = 0) => {
  const n = Number(v);
  return Math.round((Number.isFinite(n) ? n : f) * 1000) / 1000;
};

async function getItem(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventoryItems)
    .where(
      and(
        eq(inventoryItems.organizationId, orgId),
        eq(inventoryItems.publicId, norm),
      ),
    )
    .limit(1);
  const i = rows[0];
  return i && i.deletedAt == null ? i : null;
}

async function getStockCount(db: Db, orgId: string, publicId: string) {
  const norm = safeNormalizePublicId(publicId);
  if (!norm) return null;
  const rows = await db
    .select()
    .from(inventoryStockCounts)
    .where(
      and(
        eq(inventoryStockCounts.organizationId, orgId),
        eq(inventoryStockCounts.publicId, norm),
      ),
    )
    .limit(1);
  const c = rows[0];
  return c && c.deletedAt == null ? c : null;
}

// Catalog link (productsServices) for an inventory item, by publicId FK.
async function getLinkedCatalog(db: Db, itemPublicId: string) {
  const rows = await db
    .select()
    .from(productsServices)
    .where(eq(productsServices.linkedInventoryItemPublicId, itemPublicId));
  return rows.find((r) => r.deletedAt == null) ?? null;
}

function mapMovement(m: Movement, itemPublicId?: string) {
  return {
    id: m.publicId,
    itemId: itemPublicId,
    movementType: m.movementType,
    quantity: Number(m.quantity ?? 0),
    stockBefore: m.stockBefore ?? undefined,
    stockAfter: m.stockAfter ?? undefined,
    unitCost: m.unitCost ?? undefined,
    referenceType: m.referenceType ?? undefined,
    referenceId: m.referenceId ?? undefined,
    batchNumber: m.batchNumber ?? undefined,
    expiryDate: m.expiryDate ?? undefined,
    notes: m.notes ?? undefined,
    createdAt: iso(m.createdAt),
    createdBy: undefined,
  };
}

function mapStockCountItem(
  ci: CountItem,
  countPublicId: string,
  itemPublicId?: string,
) {
  return {
    id: ci.publicId,
    stockCountId: countPublicId,
    itemId: itemPublicId ?? "",
    expectedQuantity: ci.expectedQuantity ?? undefined,
    countedQuantity: ci.countedQuantity ?? undefined,
    varianceQuantity: ci.varianceQuantity ?? undefined,
    status: ci.status ?? undefined,
    notes: ci.notes ?? undefined,
  };
}

async function mapStockCount(db: Db, count: Count) {
  const items = await db
    .select()
    .from(inventoryStockCountItems)
    .where(eq(inventoryStockCountItems.stockCountId, count.publicId));
  const visible = items.filter((i) => i.deletedAt == null);
  return {
    id: count.publicId,
    countNumber: count.countNumber ?? undefined,
    countType: count.countType ?? undefined,
    status: count.status ?? undefined,
    scheduledAt: count.scheduledAt ? iso(count.scheduledAt) : undefined,
    completedAt: count.completedAt ? iso(count.completedAt) : undefined,
    notes: count.notes ?? undefined,
    createdAt: iso(count.createdAt),
    updatedAt: iso(count.updatedAt ?? count.createdAt),
    // inventoryItemId already holds the item's publicId (FK convention)
    items: visible.map((i) =>
      mapStockCountItem(i, count.publicId, i.inventoryItemId),
    ),
  };
}

function itemBase(item: Item, related: {
  category?: { publicId: string; name: string } | null;
  primarySupplier?: { publicId: string; companyName: string } | null;
  linkedCatalog?: typeof productsServices.$inferSelect | null;
}) {
  const currentStock = Number(item.currentStock ?? 0);
  const reorderPoint = Number(item.minimumStock ?? 0);
  const cat = related.category;
  const sup = related.primarySupplier;
  const lc = related.linkedCatalog;
  return {
    id: item.publicId,
    sku: item.sku,
    barcode: item.barcode ?? undefined,
    name: item.itemName,
    description: item.itemDescription ?? undefined,
    categoryId: cat?.publicId ?? undefined,
    categoryName: cat?.name ?? undefined,
    locationId: item.locationId ?? undefined,
    unit: item.unitOfMeasure ?? "τεμ.",
    costPrice: Number(item.costPrice ?? 0),
    sellingPrice: item.retailPrice ?? undefined,
    wholesalePrice: item.wholesalePrice ?? undefined,
    currentStock,
    reservedStock: Number(item.reservedStock ?? 0),
    minimumStock: Number(item.minimumStock ?? 0),
    reorderPoint,
    reorderQuantity: Number(item.reorderQuantity ?? 1),
    primarySupplierId: sup?.publicId ?? undefined,
    primarySupplierName: sup?.companyName ?? undefined,
    location: item.warehouseLocation ?? undefined,
    weightKg: item.weightKg ?? undefined,
    status: item.isActive === false ? "inactive" : "active",
    trackStock: item.trackStock !== false,
    allowNegativeStock: Boolean(item.allowNegativeStock),
    trackingMode: item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : null,
    warrantyMonths: item.warrantyMonths ?? null,
    notes: item.storageNotes ?? undefined,
    createdAt: iso(item.createdAt),
    updatedAt: iso(item.updatedAt ?? item.createdAt),
    lowStock: item.trackStock === false ? false : currentStock <= reorderPoint,
    isSellable: Boolean(lc && lc.isActive !== false),
    linkedCatalogItemId: lc?.publicId ?? undefined,
    linkedCatalogItemName: lc?.customName ?? undefined,
    linkedCatalogSummary: lc
      ? {
          id: lc.publicId,
          customName: lc.customName,
          templateId: lc.templatePublicId,
          itemType: lc.itemType ?? "product",
          isActive: lc.isActive !== false,
          isMadeInHouse: Boolean(lc.isMadeInHouse),
        }
      : undefined,
  };
}

async function mapInventoryItem(
  db: Db,
  item: Item,
  opts?: { includeSuppliers?: boolean; includeMovements?: boolean },
) {
  const orgId = item.organizationId;
  const [cats, sups, linkedCatalog] = await Promise.all([
    item.categoryId
      ? db.select().from(inventoryCategories).where(
          and(
            eq(inventoryCategories.organizationId, orgId),
            eq(inventoryCategories.publicId, item.categoryId),
          ),
        ).limit(1)
      : Promise.resolve([]),
    item.primarySupplierId
      ? db.select().from(inventorySuppliers).where(
          and(
            eq(inventorySuppliers.organizationId, orgId),
            eq(inventorySuppliers.publicId, item.primarySupplierId),
          ),
        ).limit(1)
      : Promise.resolve([]),
    getLinkedCatalog(db, item.publicId),
  ]);
  const cat = cats[0] && cats[0].deletedAt == null ? cats[0] : null;
  const sup = sups[0] && sups[0].deletedAt == null ? sups[0] : null;

  const base = itemBase(item, {
    category: cat ? { publicId: cat.publicId, name: cat.name } : null,
    primarySupplier: sup
      ? { publicId: sup.publicId, companyName: sup.companyName }
      : null,
    linkedCatalog,
  });

  let suppliers: unknown[] | undefined;
  if (opts?.includeSuppliers) {
    const links = (
      await db
        .select()
        .from(inventoryItemSuppliers)
        .where(eq(inventoryItemSuppliers.inventoryItemId, item.publicId))
    ).filter((l) => l.deletedAt == null);
    const supRows = await db
      .select()
      .from(inventorySuppliers)
      .where(eq(inventorySuppliers.organizationId, orgId));
    const byId = new Map(supRows.map((s) => [s.publicId, s]));
    suppliers = links
      .sort((l, r) => Number(r.isPrimary ?? false) - Number(l.isPrimary ?? false))
      .map((l) => ({
        id: l.publicId,
        supplierId: l.supplierId,
        supplierName: byId.get(l.supplierId)?.companyName ?? undefined,
        supplierSku: l.supplierSku ?? undefined,
        costPrice: l.costPrice ?? undefined,
        leadTimeDays: l.leadTimeDays ?? undefined,
        minimumOrderQty: l.minimumOrderQty ?? undefined,
        isPreferred: Boolean(l.isPrimary),
      }));
  }

  let recentMovements: unknown[] | undefined;
  if (opts?.includeMovements) {
    const moves = (
      await db
        .select()
        .from(inventoryStockMovements)
        .where(eq(inventoryStockMovements.inventoryItemId, item.publicId))
    )
      .filter((m) => m.deletedAt == null)
      .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
      .slice(0, 20);
    recentMovements = moves.map((m) => mapMovement(m, item.publicId));
  }

  return { ...base, suppliers, recentMovements };
}

async function createMovementRecord(
  db: Db,
  organizationId: string,
  itemPublicId: string,
  input: {
    movementType: string;
    quantity: number;
    stockBefore?: number;
    stockAfter?: number;
    unitCost?: number | null;
    referenceType?: string;
    referenceId?: string | number;
    batchNumber?: string;
    expiryDate?: string;
    trackingDetail?: TrackingDetail;
    notes?: string;
    publicId?: string;
    syncId?: string;
  },
) {
  const now = Date.now();
  const publicId =
    input.publicId ??
    (await allocatePublicId("inventoryStockMovements", (c) =>
      publicIdExists(db, inventoryStockMovements, organizationId, c),
    ));
  await db.insert(inventoryStockMovements).values({
    organizationId,
    publicId,
    inventoryItemId: itemPublicId,
    movementType: input.movementType,
    quantity: sanitizeQuantity(input.quantity),
    stockBefore: input.stockBefore ?? null,
    stockAfter: input.stockAfter ?? null,
    unitCost: input.unitCost ?? null,
    referenceType: input.referenceType,
    referenceId:
      input.referenceId !== undefined && input.referenceId !== null
        ? String(input.referenceId)
        : null,
    batchNumber: toOptionalString(input.batchNumber),
    expiryDate: toOptionalString(input.expiryDate),
    trackingDetail: input.trackingDetail ?? null,
    notes: toOptionalString(input.notes),
    createdAt: now,
    ...buildCreateSyncFields({ now, syncId: input.syncId ?? publicId }),
  });
  const rows = await db
    .select()
    .from(inventoryStockMovements)
    .where(
      and(
        eq(inventoryStockMovements.organizationId, organizationId),
        eq(inventoryStockMovements.publicId, publicId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

const listInventoryItems: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 500)), 1), 500);
  const q = String(args.q ?? "").trim().toLowerCase();

  const [allItems, cats, sups, catalog] = await Promise.all([
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(inventoryCategories).where(eq(inventoryCategories.organizationId, orgId)),
    db.select().from(inventorySuppliers).where(eq(inventorySuppliers.organizationId, orgId)),
    db.select().from(productsServices).where(eq(productsServices.organizationId, orgId)),
  ]);

  let items = allItems.filter((i) => i.deletedAt == null);
  if (args.categoryId) items = items.filter((i) => i.categoryId === normalizePublicId(String(args.categoryId)));
  if (args.supplierId) items = items.filter((i) => i.primarySupplierId === normalizePublicId(String(args.supplierId)));
  if (args.status) {
    const wantActive = args.status === "active";
    items = items.filter((i) => (i.isActive !== false) === wantActive);
  }
  if (args.lowStock) {
    items = items.filter(
      (i) => Number(i.currentStock ?? 0) <= Number(i.minimumStock ?? 0),
    );
  }
  if (q) {
    items = items.filter((i) =>
      [i.itemName, i.sku, i.barcode].filter(Boolean).join(" ").toLowerCase().includes(q),
    );
  }

  const catById = new Map(cats.map((c) => [c.publicId, c]));
  const supById = new Map(sups.map((s) => [s.publicId, s]));
  const catalogByItem = new Map(
    catalog
      .filter((c) => c.deletedAt == null && c.linkedInventoryItemPublicId)
      .map((c) => [c.linkedInventoryItemPublicId!, c]),
  );

  let mapped = items
    .sort((l, r) => l.itemName.localeCompare(r.itemName))
    .slice(0, limit)
    .map((i) => {
      const cat = i.categoryId ? catById.get(i.categoryId) : null;
      const sup = i.primarySupplierId ? supById.get(i.primarySupplierId) : null;
      return itemBase(i, {
        category: cat && cat.deletedAt == null ? { publicId: cat.publicId, name: cat.name } : null,
        primarySupplier:
          sup && sup.deletedAt == null
            ? { publicId: sup.publicId, companyName: sup.companyName }
            : null,
        linkedCatalog: catalogByItem.get(i.publicId) ?? null,
      });
    });

  if (args.sellable !== undefined) {
    mapped = mapped.filter((m) => (args.sellable ? m.isSellable : !m.isSellable));
  }
  return mapped;
};

const getInventoryItem: RpcHandler = async ({ db, session, args }) => {
  const item = await getItem(db, session.organizationId, String(args.id));
  if (!item) return null;
  return mapInventoryItem(db, item, { includeSuppliers: true, includeMovements: true });
};

const upsertInventoryItem: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const sku = String(args.sku ?? "").trim();
  const name = String(args.name ?? "").trim();
  if (!sku) throw new HttpError(400, "SKU is required");
  if (!name) throw new HttpError(400, "Item name is required");
  if (args.sellable?.enabled && args.sellingPrice === undefined)
    throw new HttpError(400, "Selling price is required for sellable inventory items");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.upsertInventoryItem",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: args.id ? "optional" : "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        const requestedId = args.id ? normalizePublicId(String(args.id)) : null;
        const categoryId = args.categoryId ? normalizePublicId(String(args.categoryId)) : null;
        const primarySupplierId = args.primarySupplierId
          ? normalizePublicId(String(args.primarySupplierId))
          : null;
        const suppliedIds = Array.isArray(args.suppliers)
          ? args.suppliers.map((supplier: Record<string, unknown>) => normalizePublicId(String(supplier.supplierId)))
          : [];
        await lockMutationResources(tx, [
          { table: "inventory_items", publicId: requestedId ?? String(args.syncId ?? args.clientMutationId) },
          ...(categoryId ? [{ table: "inventory_categories", publicId: categoryId }] : []),
          ...[...new Set([primarySupplierId, ...suppliedIds].filter(Boolean) as string[])].map((publicId) => ({
            table: "inventory_suppliers",
            publicId,
          })),
        ]);
        const existing = requestedId ? await getItem(tx, organizationId, requestedId) : null;
        const category = categoryId ? await getCategory(tx, organizationId, categoryId) : null;
        if (categoryId && !category) throw new HttpError(404, "Category not found");
        const primarySupplier = primarySupplierId
          ? await getSupplier(tx, organizationId, primarySupplierId)
          : null;
        if (primarySupplierId && !primarySupplier) throw new HttpError(404, "Primary supplier not found");
        const locationId = args.locationId != null && String(args.locationId).trim() !== ""
          ? await requireLocation(tx, organizationId, args.locationId)
          : undefined;
        const payload = {
          sku,
          barcode: toOptionalString(args.barcode),
          itemName: name,
          itemDescription: toOptionalString(args.description),
          categoryId: category?.publicId ?? null,
          primarySupplierId: primarySupplier?.publicId ?? null,
          unitOfMeasure: toOptionalString(args.unit) ?? "τεμ.",
          costPrice: sanitizeMoney(args.costPrice, 0),
          retailPrice: args.sellingPrice !== undefined ? sanitizeMoney(args.sellingPrice, 0) : null,
          wholesalePrice: args.wholesalePrice !== undefined ? sanitizeMoney(args.wholesalePrice, 0) : null,
          currentStock: sanitizeQuantity(args.currentStock, 0),
          reservedStock: 0,
          minimumStock: sanitizeQuantity(args.minimumStock, 0),
          reorderQuantity: sanitizeQuantity(args.reorderQuantity, 1),
          warehouseLocation: toOptionalString(args.location),
          weightKg: args.weightKg ?? null,
          trackStock: args.trackStock !== false,
          allowNegativeStock: Boolean(args.allowNegativeStock),
          storageNotes: toOptionalString(args.notes),
          isActive: (args.status ?? "active") === "active",
          trackingMode: null as "serial" | "lot" | null,
          warrantyMonths: null as number | null,
        };
        const requestedMode = args.trackingMode === "serial" || args.trackingMode === "lot"
          ? args.trackingMode
          : null;
        const currentMode = existing ? itemTrackingMode(existing) : null;
        payload.trackingMode = args.trackingMode === undefined ? currentMode : requestedMode;
        if (!existing && payload.trackingMode && payload.currentStock !== 0) {
          throw new HttpError(400, "Tracked items start at 0 stock — receive units with serial/lot detail");
        }
        if (existing && payload.trackingMode !== currentMode && Number(existing.currentStock ?? 0) !== 0) {
          throw new HttpError(409, "Tracking mode can only change while the item's stock is 0");
        }
        payload.warrantyMonths = args.warrantyMonths === undefined
          ? existing?.warrantyMonths ?? null
          : args.warrantyMonths == null
            ? null
            : Math.max(0, Math.trunc(Number(args.warrantyMonths)));
        const publicId = existing?.publicId ?? requestedId ?? await allocatePublicId(
          "inventoryItems",
          (candidate) => publicIdExists(tx, inventoryItems, organizationId, candidate),
        );
        const createdNewItem = !existing;
        const effectiveLocationId = createdNewItem
          ? locationId ?? await resolveRequiredLocation(tx, organizationId, undefined)
          : locationId;
        const now = Date.now();
        if (existing) {
          const updated = await tx.update(inventoryItems).set({
            ...payload,
            ...(effectiveLocationId !== undefined ? { locationId: effectiveLocationId } : {}),
            deletedAt: null,
            deletedByUserId: null,
            ...(args.syncId ? { syncId: args.syncId } : {}),
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItems.version),
          }).where(and(
            eq(inventoryItems.organizationId, organizationId),
            eq(inventoryItems.id, existing.id),
            isNull(inventoryItems.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
          )).returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent: () => getItem(tx, organizationId, publicId),
              safeCurrent: (current) => ({ id: current.publicId, sku: current.sku, name: current.itemName, version: current.version }),
            });
          }
        } else {
          if (expectedVersion != null) throw new HttpError(409, "The inventory item no longer exists");
          await tx.insert(inventoryItems).values({
            organizationId,
            publicId,
            createdAt: now,
            locationId: effectiveLocationId,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId ?? publicId }),
            ...payload,
          });
        }
        if (Array.isArray(args.suppliers)) {
          const current = await tx.select().from(inventoryItemSuppliers).where(and(
            eq(inventoryItemSuppliers.organizationId, organizationId),
            eq(inventoryItemSuppliers.inventoryItemId, publicId),
          ));
          await lockMutationResources(tx, current.map((link) => ({
            table: "inventory_item_suppliers",
            publicId: link.publicId,
          })));
          await tx.update(inventoryItemSuppliers).set({
            deletedAt: now,
            deletedByUserId: userId,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItemSuppliers.version),
          }).where(and(
            eq(inventoryItemSuppliers.organizationId, organizationId),
            eq(inventoryItemSuppliers.inventoryItemId, publicId),
            isNull(inventoryItemSuppliers.deletedAt),
          ));
          for (const supplierInput of args.suppliers) {
            const linked = await getSupplier(tx, organizationId, String(supplierInput.supplierId));
            if (!linked) throw new HttpError(404, "Supplier not found");
            const linkPublic = await allocatePublicId(
              "inventoryItemSuppliers",
              (candidate) => publicIdExists(tx, inventoryItemSuppliers, organizationId, candidate),
            );
            await tx.insert(inventoryItemSuppliers).values({
              organizationId,
              publicId: linkPublic,
              inventoryItemId: publicId,
              supplierId: linked.publicId,
              supplierSku: toOptionalString(supplierInput.supplierSku),
              costPrice: supplierInput.costPrice !== undefined ? sanitizeMoney(supplierInput.costPrice, 0) : null,
              leadTimeDays: supplierInput.leadTimeDays ?? null,
              minimumOrderQty: supplierInput.minimumOrderQty !== undefined
                ? sanitizeQuantity(supplierInput.minimumOrderQty, 1)
                : null,
              isPrimary: Boolean(supplierInput.isPreferred),
              createdAt: now,
              ...buildCreateSyncFields({ now, userId }),
            });
          }
        }
        if (createdNewItem && payload.currentStock > 0) {
          await createMovementRecord(tx, organizationId, publicId, {
            movementType: "initial",
            quantity: payload.currentStock,
            stockBefore: 0,
            stockAfter: payload.currentStock,
            unitCost: payload.costPrice,
            referenceType: "manual",
            notes: "Initial stock",
          });
        }
        const item = await getItem(tx, organizationId, publicId);
        if (!item) throw new HttpError(500, "Item could not be saved");
        const result = await mapInventoryItem(tx, item, { includeSuppliers: true, includeMovements: true });
        await logEntityActivity(
          { db: tx, session, args },
          existing
            ? { action: "update", entityType: "inventory_item", before: existing, after: item }
            : { action: "create", entityType: "inventory_item", before: null, after: item },
        );
        return {
          result,
          touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
          entityKinds: ["inventoryItems", "inventoryItemSuppliers", "inventoryStockMovements"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const deleteInventoryItem: RpcHandler = async ({ session, args, pool, env }) => {
  const { organizationId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.deleteInventoryItem",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" },
      },
      async ({ tx, expectedVersion }) => {
        const publicId = normalizePublicId(String(args.id));
        await lockMutationResources(tx, [{ table: "inventory_items", publicId }]);
        const item = await getItem(tx, organizationId, publicId);
        if (!item) throw new HttpError(404, "Item not found");
        const now = Date.now();
        await guardDeleteInTransaction(
          tx,
          organizationId,
          "inventory_item",
          item.publicId,
          args.cascade === true,
          { userId },
          now,
        );
        const [supplierLinks, movements] = await Promise.all([
          tx.select().from(inventoryItemSuppliers).where(and(
            eq(inventoryItemSuppliers.organizationId, organizationId),
            eq(inventoryItemSuppliers.inventoryItemId, item.publicId),
          )),
          tx.select().from(inventoryStockMovements).where(and(
            eq(inventoryStockMovements.organizationId, organizationId),
            eq(inventoryStockMovements.inventoryItemId, item.publicId),
          )),
        ]);
        await lockMutationResources(tx, [
          ...supplierLinks.map((link) => ({ table: "inventory_item_suppliers", publicId: link.publicId })),
          ...movements.map((movement) => ({ table: "inventory_stock_movements", publicId: movement.publicId })),
        ]);
        await tx.update(inventoryItemSuppliers).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryItemSuppliers.version),
        }).where(and(
          eq(inventoryItemSuppliers.organizationId, organizationId),
          eq(inventoryItemSuppliers.inventoryItemId, item.publicId),
          isNull(inventoryItemSuppliers.deletedAt),
        ));
        await tx.update(inventoryStockMovements).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryStockMovements.version),
        }).where(and(
          eq(inventoryStockMovements.organizationId, organizationId),
          eq(inventoryStockMovements.inventoryItemId, item.publicId),
          isNull(inventoryStockMovements.deletedAt),
        ));
        const deleted = await tx.update(inventoryItems).set({
          deletedAt: now,
          deletedByUserId: userId,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryItems.version),
        }).where(and(
          eq(inventoryItems.organizationId, organizationId),
          eq(inventoryItems.id, item.id),
          isNull(inventoryItems.deletedAt),
          ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: deleted,
            expectedVersion,
            loadCurrent: async () => (await tx.select().from(inventoryItems).where(and(
              eq(inventoryItems.organizationId, organizationId),
              eq(inventoryItems.publicId, publicId),
            )).limit(1))[0] ?? null,
            safeCurrent: (current) => ({ id: current.publicId, sku: current.sku, version: current.version, deletedAt: current.deletedAt }),
          });
        }
        await logEntityActivity(
          { db: tx, session, args },
          { action: "delete", entityType: "inventory_item", before: item, after: null },
        );
        return {
          result: { success: true },
          touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
          entityKinds: ["inventoryItems", "inventoryItemSuppliers", "inventoryStockMovements"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const listStockMovements: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 200);
  let movements: Movement[];
  if (args.itemId) {
    const item = await getItem(db, orgId, String(args.itemId));
    if (!item) return [];
    movements = await db
      .select()
      .from(inventoryStockMovements)
      .where(eq(inventoryStockMovements.inventoryItemId, item.publicId));
  } else {
    movements = await db
      .select()
      .from(inventoryStockMovements)
      .where(eq(inventoryStockMovements.organizationId, orgId));
  }
  return movements
    .filter((m) => m.organizationId === orgId && m.deletedAt == null)
    .sort((l, r) => Number(r.createdAt) - Number(l.createdAt))
    .slice(0, limit)
    .map((m) => mapMovement(m, m.inventoryItemId));
};

const createStockMovement: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId, userId } = session;
  const movementPublicId = safeNormalizePublicId(args.syncId) ?? "";
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.createStockMovement",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "inventory_items", publicId: String(args.itemId) },
          ...(movementPublicId
            ? [{ table: "inventory_stock_movements", publicId: movementPublicId }]
            : []),
        ]);

        if (movementPublicId) {
          const rows = await tx
            .select()
            .from(inventoryStockMovements)
            .where(
              and(
                eq(inventoryStockMovements.organizationId, organizationId),
                eq(inventoryStockMovements.publicId, movementPublicId),
              ),
            )
            .limit(1);
          const existing = rows[0];
          if (existing && existing.deletedAt == null) {
            return {
              result: mapMovement(existing, existing.inventoryItemId),
              touchedSyncIds: [String(existing.syncId ?? movementPublicId)],
              entityKinds: ["inventoryItems", "inventoryStockMovements"],
            };
          }
        }

        const item = await getItem(tx, organizationId, String(args.itemId));
        if (!item) throw new HttpError(404, "Item not found");
        const movementType = String(args.movementType ?? "");
        const stockBefore = Number(item.currentStock ?? 0);
        let stockChange = Number(args.quantity ?? 0);
        if (["out", "sale", "damaged", "expired"].includes(movementType)) {
          stockChange = -Math.abs(stockChange);
        } else if (["in", "return", "initial"].includes(movementType)) {
          stockChange = Math.abs(stockChange);
        }
        const stockAfter = stockBefore + stockChange;
        if (stockAfter < 0 && !item.allowNegativeStock && item.trackStock !== false) {
          throw new HttpError(409, "Insufficient stock");
        }

        const requestedDetail: TrackingDetail | undefined =
          args.serials || args.lots
            ? {
                serials: args.serials as string[] | undefined,
                lots: args.lots as TrackingDetail["lots"],
              }
            : undefined;
        let trackingDetail: TrackingDetail = {};
        if (itemTrackingMode(item)) {
          trackingDetail = stockChange >= 0
            ? await applyTrackedIncrease(tx, {
                organizationId,
                userId,
                item,
                quantity: stockChange,
                detail: requestedDetail,
                sourceType: toOptionalString(args.referenceType) ?? "manual",
                sourceId: toOptionalString(args.referenceId),
              })
            : await applyTrackedDecrease(tx, {
                organizationId,
                userId,
                item,
                quantity: -stockChange,
                detail: requestedDetail,
                autoPick: false,
                consumeStatus: movementType === "sale" ? "sold" : "removed",
                refType: toOptionalString(args.referenceType) ?? "manual",
                refId: toOptionalString(args.referenceId),
              });
        }

        const now = Date.now();
        const updated = await tx
          .update(inventoryItems)
          .set({
            currentStock: stockAfter,
            version: atomicVersionIncrement(inventoryItems.version),
            updatedByUserId: userId,
            updatedAt: now,
          })
          .where(
            expectedVersion == null
              ? eq(inventoryItems.id, item.id)
              : and(
                  eq(inventoryItems.id, item.id),
                  eq(inventoryItems.version, expectedVersion),
                ),
          )
          .returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated,
            expectedVersion,
            loadCurrent: () => getItem(tx, organizationId, item.publicId),
            safeCurrent: (current) => ({
              id: current.publicId,
              currentStock: current.currentStock,
              version: current.version,
              deletedAt: current.deletedAt,
            }),
          });
        }

        const movement = await createMovementRecord(tx, organizationId, item.publicId, {
          movementType,
          quantity: stockChange,
          stockBefore,
          stockAfter,
          unitCost: args.unitCost !== undefined ? args.unitCost : item.costPrice,
          referenceType: toOptionalString(args.referenceType) ?? "manual",
          referenceId: toOptionalString(args.referenceId),
          batchNumber: toOptionalString(args.batchNumber),
          expiryDate: toOptionalString(args.expiryDate),
          trackingDetail: trackingDetail.serials || trackingDetail.lots
            ? trackingDetail
            : undefined,
          notes: toOptionalString(args.notes),
          publicId: movementPublicId || undefined,
          syncId: movementPublicId || undefined,
        });

        const result = movement ? mapMovement(movement, item.publicId) : null;
        await logEntityActivity(
          { db: tx, session, args },
          {
            action: "update",
            entityType: "inventory_item",
            before: item,
            after: await getItem(tx, organizationId, item.publicId),
          },
        );
        return {
          result,
          touchedSyncIds: [String(item.syncId ?? args.syncId ?? item.publicId)],
          entityKinds: ["inventoryItems", "inventoryStockMovements"],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const listStockCounts: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const limit = Math.min(Math.max(Math.trunc(Number(args.limit ?? 100)), 1), 200);
  const counts = await db
    .select()
    .from(inventoryStockCounts)
    .where(eq(inventoryStockCounts.organizationId, orgId));
  const visible = counts
    .filter((c) => c.deletedAt == null)
    .sort(
      (l, r) =>
        Number(r.completedAt ?? r.updatedAt ?? r.createdAt) -
        Number(l.completedAt ?? l.updatedAt ?? l.createdAt),
    )
    .slice(0, limit);
  return Promise.all(visible.map((c) => mapStockCount(db, c)));
};

const reconcileStockCount: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const countPublicId = String(args.syncId ?? "").trim();
  if (!countPublicId) throw new HttpError(400, "Stock count ID is required");
  const inputItems: any[] = Array.isArray(args.items) ? args.items : [];
  for (const input of inputItems) {
    const counted = Number(input.countedQuantity);
    if (!Number.isFinite(counted) || counted < 0) {
      throw new HttpError(400, "Counted quantity must be zero or greater");
    }
  }
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.reconcileStockCount",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "inventory_stock_counts", publicId: countPublicId },
          ...inputItems.map((input) => ({
            table: "inventory_items",
            publicId: safeNormalizePublicId(input.itemId) ?? String(input.itemId),
          })),
        ]);

        const existingCount = await getStockCount(tx, organizationId, countPublicId);
        if (existingCount) {
          const [countItems, movements] = await Promise.all([
            tx.select().from(inventoryStockCountItems).where(
              and(
                eq(inventoryStockCountItems.organizationId, organizationId),
                eq(inventoryStockCountItems.stockCountId, existingCount.publicId),
              ),
            ),
            tx.select().from(inventoryStockMovements).where(
              eq(inventoryStockMovements.organizationId, organizationId),
            ),
          ]);
          const result = {
            stockCount: await mapStockCount(tx, existingCount),
            countItems: countItems
              .filter((item) => item.deletedAt == null)
              .map((item) => mapStockCountItem(
                item,
                existingCount.publicId,
                item.inventoryItemId,
              )),
            movements: movements
              .filter(
                (movement) =>
                  movement.deletedAt == null &&
                  movement.referenceType === "stock_count" &&
                  movement.referenceId === existingCount.publicId,
              )
              .map((movement) => mapMovement(movement, movement.inventoryItemId)),
          };
          return {
            result,
            touchedSyncIds: [String(existingCount.syncId ?? existingCount.publicId)],
            entityKinds: [
              "inventoryItems",
              "inventoryStockCounts",
              "inventoryStockCountItems",
              "inventoryStockMovements",
            ],
          };
        }

        if (inputItems.length === 0) {
          throw new HttpError(400, "At least one counted item is required");
        }
        const countedItemIds = new Set<string>();
        const countItemIds = new Set<string>();
        const movementIds = new Set<string>();
        for (const input of inputItems) {
          const itemId = safeNormalizePublicId(input.itemId) ?? String(input.itemId);
          const countItemId = String(input.countItemId);
          const movementId = input.movementId ? String(input.movementId) : null;
          if (countedItemIds.has(itemId)) {
            throw new HttpError(400, `Item ${input.itemId} appears more than once`);
          }
          if (countItemIds.has(countItemId)) {
            throw new HttpError(400, `Duplicate count item ${countItemId}`);
          }
          if (movementId && movementIds.has(movementId)) {
            throw new HttpError(400, `Duplicate stock movement ${movementId}`);
          }
          countedItemIds.add(itemId);
          countItemIds.add(countItemId);
          if (movementId) movementIds.add(movementId);
        }
        const prepared: { input: any; item: Item }[] = [];
        for (const input of inputItems) {
          const item = await getItem(tx, organizationId, String(input.itemId));
          if (!item) throw new HttpError(404, "Item not found");
          if (itemTrackingMode(item)) {
            throw new HttpError(
              409,
              `"${item.itemName}" is serial/lot-tracked — adjust it with a stock movement carrying serial/lot detail, not a count`,
            );
          }
          prepared.push({ input, item });
        }

        const now = Date.now();
        const countLocationId =
          args.locationId != null && String(args.locationId).trim() !== ""
            ? await requireLocation(tx, organizationId, args.locationId)
            : prepared[0]?.item.locationId ??
              (await resolveRequiredLocation(tx, organizationId, undefined));
        await tx.insert(inventoryStockCounts).values({
          organizationId,
          publicId: countPublicId,
          countNumber: toOptionalString(args.countNumber) ?? countPublicId,
          countType: toOptionalString(args.countType) ?? "single_item",
          status: toOptionalString(args.status) ?? "reconciled",
          locationId: countLocationId,
          completedAt: now,
          notes: toOptionalString(args.notes),
          createdByUserId: userId,
          createdAt: now,
          ...buildCreateSyncFields({ now, userId, syncId: countPublicId }),
        });
        const count = (await getStockCount(tx, organizationId, countPublicId))!;
        const mappedCountItems: ReturnType<typeof mapStockCountItem>[] = [];
        const mappedMovements: ReturnType<typeof mapMovement>[] = [];
        const mappedInventoryItems: unknown[] = [];

        for (const { input, item } of prepared) {
          const expectedQuantity = Number(item.currentStock ?? 0);
          const countedQuantity = sanitizeQuantity(input.countedQuantity);
          const varianceQuantity = sanitizeQuantity(countedQuantity - expectedQuantity);
          const itemExpectedVersion = input.expectedVersion ??
            (prepared.length === 1 ? expectedVersion : undefined);
          const updated = await tx.update(inventoryItems).set({
            currentStock: countedQuantity,
            version: atomicVersionIncrement(inventoryItems.version),
            updatedByUserId: userId,
            updatedAt: now,
          }).where(
            itemExpectedVersion == null
              ? eq(inventoryItems.id, item.id)
              : and(
                  eq(inventoryItems.id, item.id),
                  eq(inventoryItems.version, Number(itemExpectedVersion)),
                ),
          ).returning();
          if (itemExpectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion: Number(itemExpectedVersion),
              loadCurrent: () => getItem(tx, organizationId, item.publicId),
              safeCurrent: (current) => ({
                id: current.publicId,
                currentStock: current.currentStock,
                version: current.version,
                deletedAt: current.deletedAt,
              }),
            });
          }

          await tx.insert(inventoryStockCountItems).values({
            organizationId,
            publicId: String(input.countItemId),
            stockCountId: count.publicId,
            inventoryItemId: item.publicId,
            expectedQuantity,
            countedQuantity,
            varianceQuantity,
            status: "reconciled",
            notes: toOptionalString(input.notes),
            createdAt: now,
            ...buildCreateSyncFields({
              now,
              userId,
              syncId: String(input.countItemId),
            }),
          });
          const [countItem] = await tx.select().from(inventoryStockCountItems)
            .where(
              and(
                eq(inventoryStockCountItems.organizationId, organizationId),
                eq(inventoryStockCountItems.publicId, String(input.countItemId)),
              ),
            )
            .limit(1);
          if (countItem) {
            mappedCountItems.push(
              mapStockCountItem(countItem, count.publicId, item.publicId),
            );
          }
          if (varianceQuantity !== 0) {
            const movement = await createMovementRecord(
              tx,
              organizationId,
              item.publicId,
              {
                movementType: "adjustment",
                quantity: varianceQuantity,
                stockBefore: expectedQuantity,
                stockAfter: countedQuantity,
                unitCost: item.costPrice,
                referenceType: "stock_count",
                referenceId: count.publicId,
                notes: toOptionalString(input.notes) ?? toOptionalString(args.notes),
                publicId: input.movementId ? String(input.movementId) : undefined,
                syncId: input.movementId ? String(input.movementId) : undefined,
              },
            );
            if (movement) mappedMovements.push(mapMovement(movement, item.publicId));
          }
          const patched = await getItem(tx, organizationId, item.publicId);
          if (patched) {
            mappedInventoryItems.push(
              await mapInventoryItem(tx, patched, {
                includeSuppliers: true,
                includeMovements: true,
              }),
            );
          }
          await logEntityActivity(
            { db: tx, session, args },
            {
              action: "update",
              entityType: "inventory_item",
              before: item,
              after: patched,
            },
          );
        }

        const result = {
          stockCount: await mapStockCount(tx, count),
          countItems: mappedCountItems,
          movements: mappedMovements,
          inventoryItems: mappedInventoryItems,
        };
        return {
          result,
          touchedSyncIds: [
            String(count.syncId ?? count.publicId),
            ...mappedCountItems.map((item) => item.id),
            ...mappedMovements.map((movement) => movement.id),
          ],
          entityKinds: [
            "inventoryItems",
            "inventoryStockCounts",
            "inventoryStockCountItems",
            "inventoryStockMovements",
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Cycle counting (Tier 2): items DUE for a count — never counted, or last
 *  counted more than `days` ago. Serial/lot-tracked items are excluded (their
 *  registers are the stock truth; quantity counts are refused for them). */
export async function listCountDueItems(db: Db, orgId: string, days: number) {
  const [items, counts, countItems] = await Promise.all([
    db.select().from(inventoryItems).where(eq(inventoryItems.organizationId, orgId)),
    db.select().from(inventoryStockCounts).where(eq(inventoryStockCounts.organizationId, orgId)),
    db.select().from(inventoryStockCountItems).where(eq(inventoryStockCountItems.organizationId, orgId)),
  ]);
  const countAt = new Map<string, number>(); // stockCountId -> completed/created ms
  for (const c of counts) {
    if (c.deletedAt != null) continue;
    countAt.set(c.publicId, Number(c.completedAt ?? c.createdAt ?? 0));
  }
  const lastCounted = new Map<string, number>(); // itemPublicId -> ms
  for (const ci of countItems) {
    if (ci.deletedAt != null) continue;
    const at = countAt.get(ci.stockCountId);
    if (!at) continue;
    const prev = lastCounted.get(ci.inventoryItemId) ?? 0;
    if (at > prev) lastCounted.set(ci.inventoryItemId, at);
  }
  const cutoff = Date.now() - days * 86400000;
  return items
    .filter(
      (i) =>
        i.deletedAt == null &&
        i.isActive !== false &&
        i.trackStock !== false &&
        !itemTrackingMode(i) &&
        (lastCounted.get(i.publicId) ?? 0) < cutoff,
    )
    .map((i) => ({
      id: i.publicId,
      name: i.itemName,
      sku: i.sku,
      currentStock: Number(i.currentStock ?? 0),
      lastCountedAt: lastCounted.get(i.publicId) ?? null,
      daysSinceCount: lastCounted.has(i.publicId)
        ? Math.floor((Date.now() - lastCounted.get(i.publicId)!) / 86400000)
        : null,
    }))
    .sort((a, b) => (a.lastCountedAt ?? 0) - (b.lastCountedAt ?? 0));
}

const listCountDueItemsHandler: RpcHandler = async ({ db, session, args }) => {
  const days = Math.min(365, Math.max(1, Math.trunc(Number(args.days)) || 90));
  return listCountDueItems(db, session.organizationId, days);
};

const listLowStockItems: RpcHandler = async ({ db, session }) => {
  const items = await db
    .select()
    .from(inventoryItems)
    .where(eq(inventoryItems.organizationId, session.organizationId));
  const low = items.filter(
    (i) =>
      i.deletedAt == null &&
      i.isActive !== false &&
      Number(i.currentStock ?? 0) <= Number(i.minimumStock ?? 0),
  );
  return Promise.all(low.map((i) => mapInventoryItem(db, i)));
};

/**
 * Inter-location stock transfer (Tier 1). Items belong to ONE location, so a
 * transfer decrements the source item and increments (or creates) the sibling
 * item — same SKU — at the destination location. Both sides get linked
 * transfer_out / transfer_in movements (referenceId = the out-movement id).
 * Atomic: decrement + find-or-create + increment + two movements in one tx.
 */
const transferStock: RpcHandler = async ({ db, env, session, args, pool }) => {
  const { organizationId, userId } = session;
  const quantity = Math.abs(Number(args.quantity ?? 0));
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new HttpError(400, "Quantity must be a positive number");
  }
  const sourceHint = await getItem(db, organizationId, String(args.itemId));
  if (!sourceHint) throw new HttpError(404, "Item not found");
  const toLocationHint = await requireLocation(db, organizationId, args.toLocationId);
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId,
        operationName: "inventory.transferStock",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "inventory_items", publicId: sourceHint.publicId },
          { table: "inventory_sku_locations", publicId: `${organizationId}:${sourceHint.sku}:${toLocationHint}` },
        ]);
        const source = await getItem(tx, organizationId, sourceHint.publicId);
        if (!source) throw new HttpError(404, "Item not found");
        const toLocationId = await requireLocation(tx, organizationId, args.toLocationId);
        if (source.locationId === toLocationId) {
          throw new HttpError(409, "The item is already at that location");
        }
        const sourceBefore = Number(source.currentStock ?? 0);
        const sourceAfter = sourceBefore - quantity;
        if (sourceAfter < 0 && !source.allowNegativeStock && source.trackStock !== false) {
          throw new HttpError(409, "Insufficient stock");
        }
        const orgItems = await tx.select().from(inventoryItems).where(and(
          eq(inventoryItems.organizationId, organizationId),
          eq(inventoryItems.sku, source.sku),
          eq(inventoryItems.locationId, toLocationId),
        ));
        const destination = orgItems.find((item) => item.deletedAt == null) ?? null;
        if (destination) {
          await lockMutationResources(tx, [{ table: "inventory_items", publicId: destination.publicId }]);
        }
        const now = Date.now();
        const notes = toOptionalString(args.notes);
        const destinationPublicId = destination?.publicId ?? await allocatePublicId(
          "inventoryItems",
          (candidate) => publicIdExists(tx, inventoryItems, organizationId, candidate),
        );
        const outMovementId = await allocatePublicId(
          "inventoryStockMovements",
          (candidate) => publicIdExists(tx, inventoryStockMovements, organizationId, candidate),
        );
        const sourceUpdated = await tx.update(inventoryItems).set({
          currentStock: sourceAfter,
          updatedAt: now,
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventoryItems.version),
        }).where(and(
          eq(inventoryItems.organizationId, organizationId),
          eq(inventoryItems.id, source.id),
          isNull(inventoryItems.deletedAt),
          ...(expectedVersion == null ? [] : [eq(inventoryItems.version, expectedVersion)]),
        )).returning();
        if (expectedVersion != null) {
          await resolveConditionalWrite({
            updated: sourceUpdated,
            expectedVersion,
            loadCurrent: () => getItem(tx, organizationId, source.publicId),
            safeCurrent: (current) => ({ id: current.publicId, version: current.version, stock: current.currentStock }),
          });
        }

        let destBefore = 0;
        if (destination) {
          destBefore = Number(destination.currentStock ?? 0);
          await tx.update(inventoryItems).set({
            currentStock: destBefore + quantity,
            updatedAt: now,
            updatedByUserId: userId,
            version: atomicVersionIncrement(inventoryItems.version),
          }).where(and(
            eq(inventoryItems.organizationId, organizationId),
            eq(inventoryItems.id, destination.id),
            isNull(inventoryItems.deletedAt),
          ));
        } else {
          await tx.insert(inventoryItems).values({
            organizationId,
            publicId: destinationPublicId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId, syncId: destinationPublicId }),
            sku: source.sku,
            barcode: source.barcode,
            barcodeType: source.barcodeType,
            itemName: source.itemName,
            itemNameEn: source.itemNameEn,
            itemDescription: source.itemDescription,
            categoryId: source.categoryId,
            primarySupplierId: source.primarySupplierId,
            locationId: toLocationId,
            unitOfMeasure: source.unitOfMeasure,
            costPrice: source.costPrice,
            retailPrice: source.retailPrice,
            wholesalePrice: source.wholesalePrice,
            currentStock: quantity,
            minimumStock: source.minimumStock,
            reorderQuantity: source.reorderQuantity,
            weightKg: source.weightKg,
            trackStock: source.trackStock,
            allowNegativeStock: source.allowNegativeStock,
            trackingMode: source.trackingMode,
            warrantyMonths: source.warrantyMonths,
            isActive: true,
          });
        }
        let trackingDetail: TrackingDetail = {};
        if (itemTrackingMode(source)) {
          trackingDetail = await transferTracked(tx, {
            organizationId,
            userId,
            sourceItem: source,
            destItem: destination ?? {
              publicId: destinationPublicId,
              itemName: source.itemName,
              trackingMode: source.trackingMode,
              warrantyMonths: source.warrantyMonths,
            },
            quantity,
            detail: args.serials || args.lots
              ? { serials: args.serials as string[] | undefined, lots: args.lots as TrackingDetail["lots"] }
              : undefined,
            refId: outMovementId,
          });
        }
        await createMovementRecord(tx, organizationId, source.publicId, {
          movementType: "transfer_out",
          quantity: -quantity,
          stockBefore: sourceBefore,
          stockAfter: sourceAfter,
          unitCost: source.costPrice,
          referenceType: "transfer",
          referenceId: outMovementId,
          trackingDetail: trackingDetail.serials || trackingDetail.lots ? trackingDetail : undefined,
          notes,
          publicId: outMovementId,
        });
        await createMovementRecord(tx, organizationId, destinationPublicId, {
          movementType: "transfer_in",
          quantity,
          stockBefore: destBefore,
          stockAfter: destBefore + quantity,
          unitCost: source.costPrice,
          referenceType: "transfer",
          referenceId: outMovementId,
          trackingDetail: trackingDetail.serials || trackingDetail.lots ? trackingDetail : undefined,
          notes,
        });
        const updatedSource = (await getItem(tx, organizationId, source.publicId))!;
        const updatedDestination = (await getItem(tx, organizationId, destinationPublicId))!;
        const result = {
          sourceItemId: updatedSource.publicId,
          sourceStock: Number(updatedSource.currentStock ?? 0),
          destinationItemId: updatedDestination.publicId,
          destinationStock: Number(updatedDestination.currentStock ?? 0),
          destinationCreated: !destination,
          transferReference: outMovementId,
        };
        await logEntityActivity(
          { db: tx, session, args },
          { action: "update", entityType: "inventory_item", before: source, after: updatedSource },
        );
        return {
          result,
          entityKinds: ["inventoryItems", "inventoryStockMovements"],
          touchedSyncIds: [
            String(updatedSource.syncId ?? updatedSource.publicId),
            String(updatedDestination.syncId ?? updatedDestination.publicId),
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const inventoryHandlers: Record<string, RpcHandler> = {
  "inventory.listInventorySuppliers": listInventorySuppliers,
  "inventory.listInventorySuppliersPage": listInventorySuppliersPage,
  "inventory.updateInventorySupplierAvatar": updateInventorySupplierAvatar,
  "inventory.listCoreSuppliers": listCoreSuppliers,
  "inventory.getInventorySupplier": getInventorySupplier,
  "inventory.upsertInventorySupplier": upsertInventorySupplier,
  "inventory.deleteInventorySupplier": deleteInventorySupplier,
  "inventory.listInventoryCategories": listInventoryCategories,
  "inventory.upsertInventoryCategory": upsertInventoryCategory,
  "inventory.deleteInventoryCategory": deleteInventoryCategory,
  "inventory.listInventoryItems": listInventoryItems,
  "inventory.getInventoryItem": getInventoryItem,
  "inventory.upsertInventoryItem": upsertInventoryItem,
  "inventory.deleteInventoryItem": deleteInventoryItem,
  "inventory.listStockMovements": listStockMovements,
  "inventory.createStockMovement": createStockMovement,
  "inventory.transferStock": transferStock,
  "inventory.listStockCounts": listStockCounts,
  "inventory.reconcileStockCount": reconcileStockCount,
  "inventory.listLowStockItems": listLowStockItems,
  "inventory.listCountDueItems": listCountDueItemsHandler,
};

export const inventoryMutations = [
  "inventory.upsertInventorySupplier",
  "inventory.deleteInventorySupplier",
  "inventory.upsertInventoryCategory",
  "inventory.deleteInventoryCategory",
  "inventory.upsertInventoryItem",
  "inventory.deleteInventoryItem",
  "inventory.createStockMovement",
  "inventory.transferStock",
  "inventory.reconcileStockCount",
];
