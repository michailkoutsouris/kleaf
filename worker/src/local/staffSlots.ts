// The double-booking check that replaced the Postgres exclusion constraint on
// service_appointments: an active appointment may not overlap another active
// one of the same staff member (cancelled, no-show and deleted appointments
// free their time). Every write that leaves an appointment active runs it
// inside its write transaction: the appointment handlers and History undo.
// With one writer at a time, two windows saving the same slot get one save
// and one SLOT_TAKEN.
import { sql } from "drizzle-orm";

import { RpcError } from "../lib/rpc-error";
import type { LocalDb } from "./database";

export const FREEING_STATUSES = ["cancelled", "no_show"];

export function assertStaffSlotFree(
  tx: LocalDb,
  appointment: {
    organizationId: string;
    publicId: string;
    personnelPublicId: string | null;
    status: string;
    startMs: number;
    endMs: number;
  },
) {
  if (!appointment.personnelPublicId || FREEING_STATUSES.includes(appointment.status)) return;
  const clash = tx.get(sql`
    SELECT 1 AS clash FROM service_appointments
    WHERE organization_id = ${appointment.organizationId}
      AND personnel_public_id = ${appointment.personnelPublicId}
      AND public_id <> ${appointment.publicId}
      AND deleted_at IS NULL AND COALESCE(is_active, 1) = 1
      AND status NOT IN ('cancelled', 'no_show')
      AND scheduled_start_utc < ${appointment.endMs} AND scheduled_end_utc > ${appointment.startMs}
    LIMIT 1`);
  if (clash) {
    throw new RpcError({
      status: 409,
      code: "SLOT_TAKEN",
      message: "This staff member already has an appointment at that time.",
      retryable: false,
    });
  }
}
