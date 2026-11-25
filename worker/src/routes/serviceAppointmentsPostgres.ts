// convertAppointmentToRepairOrder, still on Postgres: it moves to the business
// file with repair orders ("Vehicles, repair orders and the vehicle check-in
// log on SQLite"). The rest of the appointment handlers run on the business
// file (./serviceAppointments.ts).
import { and, eq, isNull } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import { repairOrders, serviceAppointments, vehicles } from "../db/schema";
import { allocatePublicId, normalizePublicId, safeNormalizePublicId } from "../lib/publicIds";
import { buildCreateSyncFields } from "../lib/sync";
import { RpcError } from "../lib/rpc-error";
import { runOrgMutation } from "../lib/mutation-executor";
import { atomicVersionIncrement, lockMutationResources } from "../lib/mutation-races";
import { businessToday } from "../lib/zonedDateTime";
import { HttpError } from "../session";
import type { RpcHandler } from "./types";

type Appointment = typeof serviceAppointments.$inferSelect;

function versionConflict(expectedVersion: number, current: Appointment | null): never {
  throw new RpcError({
    status: 409,
    code: "VERSION_CONFLICT",
    message: "This appointment changed elsewhere. Review the current values before saving again.",
    retryable: false,
    details: {
      expectedVersion,
      currentVersion: current?.version ?? null,
      tombstone: !current || current.deletedAt != null || current.isActive === false,
      current: current ? { ...current, id: current.publicId } : null,
    },
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const existsPublicId = (db: Db, table: any, orgId: string, c: string) =>
  db.select({ id: table.id }).from(table)
    .where(and(eq(table.organizationId, orgId), eq(table.publicId, c))).limit(1).then((r) => r.length > 0);

async function getRow(db: Db, orgId: string, pid: string): Promise<Appointment | null> {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(serviceAppointments)
    .where(and(eq(serviceAppointments.organizationId, orgId), eq(serviceAppointments.publicId, norm))).limit(1);
  return rows[0] ?? null;
}
async function getVehicle(db: Db, orgId: string, pid: string) {
  const norm = safeNormalizePublicId(pid);
  if (!norm) return null;
  const rows = await db.select().from(vehicles)
    .where(and(eq(vehicles.organizationId, orgId), eq(vehicles.publicId, norm))).limit(1);
  return rows[0] && rows[0].deletedAt == null ? rows[0] : null;
}

const convertAppointmentToRepairOrder: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "serviceAppointments.convertAppointmentToRepairOrder",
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
        const appointmentId = String(args.id);
        await lockMutationResources(tx, [
          { table: "service_appointments", publicId: appointmentId },
          ...(args.repairOrderId
            ? [{ table: "repair_orders", publicId: String(args.repairOrderId) }]
            : []),
        ]);
        const existing = await getRow(tx, orgId, appointmentId);
        if (!existing || existing.deletedAt != null || existing.isActive === false) {
          throw new HttpError(404, "Appointment not found");
        }
        if (expectedVersion != null && existing.version !== expectedVersion) {
          versionConflict(expectedVersion, existing);
        }

        if (existing.repairOrderId) {
          return {
            result: { repairOrderPublicId: existing.repairOrderId },
            entityKinds: ["serviceAppointments", "repairOrders"],
            touchedSyncIds: [String(existing.syncId ?? existing.publicId)],
          };
        }

        let repairOrderPublicId: string;
        let repairOrderSyncId: string;
        if (args.repairOrderId) {
          const normalized = safeNormalizePublicId(String(args.repairOrderId));
          const claimed = normalized
            ? (
                await tx
                  .select()
                  .from(repairOrders)
                  .where(
                    and(
                      eq(repairOrders.organizationId, orgId),
                      eq(repairOrders.publicId, normalized),
                      isNull(repairOrders.deletedAt),
                    ),
                  )
                  .limit(1)
              )[0]
            : undefined;
          if (claimed) {
            repairOrderPublicId = claimed.publicId;
            repairOrderSyncId = String(claimed.syncId ?? claimed.publicId);
          } else {
            repairOrderPublicId = normalizePublicId(String(args.repairOrderId));
            repairOrderSyncId = String(args.syncId ?? repairOrderPublicId);
          }
        } else {
          repairOrderPublicId = await allocatePublicId(
            "repairOrders",
            (candidate) => existsPublicId(tx, repairOrders, orgId, candidate),
          );
          repairOrderSyncId = String(args.syncId ?? repairOrderPublicId);
        }

        const existingRepairOrder = (
          await tx
            .select()
            .from(repairOrders)
            .where(
              and(
                eq(repairOrders.organizationId, orgId),
                eq(repairOrders.publicId, repairOrderPublicId),
                isNull(repairOrders.deletedAt),
              ),
            )
            .limit(1)
        )[0];
        if (!existingRepairOrder) {
          if (!existing.vehicleId) {
            throw new HttpError(409, "Appointment vehicle missing");
          }
          const now = Date.now();
          const vehicle = await getVehicle(tx, orgId, existing.vehicleId);
          await tx.insert(repairOrders).values({
            organizationId: orgId,
            publicId: repairOrderPublicId,
            createdAt: now,
            createdByUserId: userId,
            ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
            vehicleId: existing.vehicleId,
            vehiclePublicId: vehicle?.publicId ?? existing.vehiclePublicId,
            customerId: existing.customerId,
            customerPublicId: existing.customerPublicId,
            status: "draft",
            openedAt: businessToday(session),
            mileageAtService: vehicle?.mileage ?? null,
            complaint: existing.notes,
            technicianName: existing.assignedTechnicianName,
            isActive: true,
            subtotalAmount: 0,
            vatAmount: 0,
            discountAmount: 0,
            totalAmount: 0,
          });
        }

        const now = Date.now();
        const updated = await tx
          .update(serviceAppointments)
          .set({
            repairOrderId: repairOrderPublicId,
            repairOrderPublicId,
            status: "in_progress",
            version: atomicVersionIncrement(serviceAppointments.version),
            updatedAt: now,
            updatedByUserId: userId,
          })
          .where(
            and(
              eq(serviceAppointments.id, existing.id),
              eq(serviceAppointments.version, expectedVersion ?? existing.version),
              isNull(serviceAppointments.deletedAt),
            ),
          )
          .returning();
        if (updated.length === 0) {
          versionConflict(
            expectedVersion ?? existing.version,
            await getRow(tx, orgId, existing.publicId),
          );
        }
        return {
          result: { repairOrderPublicId },
          entityKinds: ["serviceAppointments", "repairOrders"],
          touchedSyncIds: [
            String(existing.syncId ?? existing.publicId),
            repairOrderSyncId,
          ],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const serviceAppointmentPostgresHandlers: Record<string, RpcHandler> = {
  "serviceAppointments.convertAppointmentToRepairOrder": convertAppointmentToRepairOrder,
};

export const serviceAppointmentPostgresMutations = ["serviceAppointments.convertAppointmentToRepairOrder"];
