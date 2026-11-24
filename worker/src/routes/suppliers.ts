// Supplier handlers ported to the business file. Only the avatar runs here so
// far, because avatars are attachments in the business file; the other
// supplier handlers in ./inventory.ts move here with "Suppliers on SQLite".
import { and, eq, isNull } from "drizzle-orm";

import { resolveConditionalWrite } from "../lib/mutation-races";
import { normalizePublicId } from "../lib/publicIds";
import type { LocalDb } from "../local/database";
import { fileUrl, replaceFile } from "../local/files";
import { atomicVersionIncrement, lockMutationResources, runOrgMutation } from "../local/mutations";
import { inventorySuppliers } from "../local/schema";
import { HttpError } from "../session";
import { supplierBase } from "./inventory";
import type { LocalRpcHandler } from "./types";

type Supplier = typeof inventorySuppliers.$inferSelect;

async function getSupplier(db: LocalDb, organizationId: string, publicId: string) {
  const [row] = await db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, organizationId), eq(inventorySuppliers.publicId, publicId)))
    .limit(1);
  return row && row.deletedAt == null ? row : null;
}

const supplierResponse = (s: Supplier) => ({ ...supplierBase(s), avatarUrl: fileUrl(s.avatarKey), version: s.version });

const updateInventorySupplierAvatar: LocalRpcHandler = async ({ pool, session, args }) => {
  const { organizationId, userId } = session;
  const publicId = normalizePublicId(String(args.id));
  return await runOrgMutation(
    {
      pool,
      organizationId,
      operationName: "inventory.updateInventorySupplierAvatar",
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
      // The new file and the superseded one's removal commit with the supplier row.
      const nextKey = await replaceFile(tx, organizationId, supplier.avatarKey, args.file);
      const updatedRows = await tx
        .update(inventorySuppliers)
        .set({
          avatarKey: nextKey,
          updatedAt: Date.now(),
          updatedByUserId: userId,
          version: atomicVersionIncrement(inventorySuppliers.version),
        })
        .where(
          and(
            eq(inventorySuppliers.organizationId, organizationId),
            eq(inventorySuppliers.id, supplier.id),
            isNull(inventorySuppliers.deletedAt),
            ...(expectedVersion == null ? [] : [eq(inventorySuppliers.version, expectedVersion)]),
          ),
        )
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated: updatedRows,
          expectedVersion,
          loadCurrent: () => getSupplier(tx, organizationId, publicId),
          safeCurrent: (current) => ({ id: current.publicId, avatarKey: current.avatarKey, version: current.version }),
        });
      }
      const updated = (await getSupplier(tx, organizationId, publicId))!;
      return {
        result: supplierResponse(updated),
        touchedSyncIds: [String(updated.syncId ?? updated.publicId)],
        entityKinds: ["inventorySuppliers"],
      };
    },
  );
};

export const supplierHandlers: Record<string, LocalRpcHandler> = {
  "inventory.updateInventorySupplierAvatar": updateInventorySupplierAvatar,
};
