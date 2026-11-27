// The rental agreements' automatic entries in the web-era client registry
// table, still on Postgres until "Rentals and vehicle sales listings on SQLite"
// moves them to the vehicle check-in log (./checkInLog.ts). The registry's
// handlers and its tax-authority transmission are gone.
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { clientRegistryEntries } from "../db/schema";
import { allocatePublicId, normalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { atomicVersionIncrement, lockMutationResources } from "../lib/mutation-races";

type Entry = typeof clientRegistryEntries.$inferSelect;

async function findByPublicId(
  db: Db,
  organizationId: string,
  id: string,
): Promise<Entry | null> {
  const rows = await db
    .select()
    .from(clientRegistryEntries)
    .where(
      and(
        eq(clientRegistryEntries.organizationId, organizationId),
        eq(clientRegistryEntries.publicId, normalizePublicId(id)),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function insertEntry(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    vehiclePlate: string;
    entryType: string;
    enteredAt?: number;
    vehiclePublicId?: string | null;
    customerPublicId?: string | null;
    relatedEntityType?: string | null;
    relatedPublicId?: string | null;
    notes?: string | null;
    publicId?: string;
    syncId?: string;
  },
): Promise<Entry> {
  const now = Date.now();
  const publicId =
    args.publicId ??
    (await allocatePublicId("clientRegistryEntries", async (candidate) =>
      (await findByPublicId(db, args.organizationId, candidate)) !== null,
    ));
  await db.insert(clientRegistryEntries).values({
    organizationId: args.organizationId,
    publicId,
    createdAt: now,
    ...buildCreateSyncFields({ now, userId: args.userId, syncId: args.syncId ?? publicId }),
    vehiclePlate: args.vehiclePlate.trim().toUpperCase(),
    vehiclePublicId: args.vehiclePublicId ?? null,
    customerPublicId: args.customerPublicId ?? null,
    entryType: args.entryType,
    enteredAt: args.enteredAt ?? now,
    relatedEntityType: args.relatedEntityType ?? null,
    relatedPublicId: args.relatedPublicId ?? null,
    notes: args.notes ?? null,
  });
  return (await findByPublicId(db, args.organizationId, publicId))!;
}

/**
 * Auto-log a vehicle entry from a business record (RO / rental create paths).
 * No-ops without a plate and never throws — compliance logging must not break
 * the business write; a missed auto-entry can be added manually.
 */
export async function registerVehicleEntryForRelated(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    vehiclePlate: string | null | undefined;
    vehiclePublicId?: string | null;
    customerPublicId?: string | null;
    entryType: "service" | "rental";
    relatedEntityType: "repair_order" | "rental_agreement";
    relatedPublicId: string;
  },
): Promise<void> {
  try {
    const plate = args.vehiclePlate?.trim();
    if (!plate) return;
    await lockMutationResources(db, [{
      table: "client_registry_related",
      publicId: `${args.organizationId}:${args.relatedEntityType}:${args.relatedPublicId}`,
    }]);
    // One open entry per related record (create paths only run once, but a
    // client-generated-id replay could re-enter this path).
    const existing = await db
      .select({ id: clientRegistryEntries.id })
      .from(clientRegistryEntries)
      .where(
        and(
          eq(clientRegistryEntries.organizationId, args.organizationId),
          eq(clientRegistryEntries.relatedEntityType, args.relatedEntityType),
          eq(clientRegistryEntries.relatedPublicId, args.relatedPublicId),
          isNull(clientRegistryEntries.deletedAt),
        ),
      )
      .limit(1);
    if (existing.length > 0) return;
    await insertEntry(db, {
      organizationId: args.organizationId,
      userId: args.userId,
      vehiclePlate: plate,
      entryType: args.entryType,
      vehiclePublicId: args.vehiclePublicId,
      customerPublicId: args.customerPublicId,
      relatedEntityType: args.relatedEntityType,
      relatedPublicId: args.relatedPublicId,
    });
  } catch (error) {
    console.error("client-registry auto-entry failed", error);
  }
}

/** Close the open entry linked to a business record (RO complete / rental
 *  close). Never throws (same rationale as registration). */
export async function recordVehicleExitForRelated(
  db: Db,
  args: {
    organizationId: string;
    userId: string;
    relatedEntityType: "repair_order" | "rental_agreement";
    relatedPublicId: string;
  },
): Promise<void> {
  try {
    await lockMutationResources(db, [{
      table: "client_registry_related",
      publicId: `${args.organizationId}:${args.relatedEntityType}:${args.relatedPublicId}`,
    }]);
    const rows = await db
      .select()
      .from(clientRegistryEntries)
      .where(
        and(
          eq(clientRegistryEntries.organizationId, args.organizationId),
          eq(clientRegistryEntries.relatedEntityType, args.relatedEntityType),
          eq(clientRegistryEntries.relatedPublicId, args.relatedPublicId),
          isNull(clientRegistryEntries.deletedAt),
          isNull(clientRegistryEntries.exitedAt),
        ),
      )
      .limit(1);
    const entry = rows[0];
    if (!entry) return;
    const now = Date.now();
    await db
      .update(clientRegistryEntries)
      .set({
        exitedAt: now,
        updatedAt: now,
        updatedByUserId: args.userId,
        version: atomicVersionIncrement(clientRegistryEntries.version),
      })
      .where(and(
        eq(clientRegistryEntries.organizationId, args.organizationId),
        eq(clientRegistryEntries.id, entry.id),
        isNull(clientRegistryEntries.deletedAt),
        isNull(clientRegistryEntries.exitedAt),
      ));
  } catch (error) {
    console.error("client-registry auto-exit failed", error);
  }
}
