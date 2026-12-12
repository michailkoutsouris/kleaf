// The double-booking check on service_appointments: an active appointment may not overlap another active
// one of the same staff member, kept the business's buffer apart, by the same
// clash rule as the slot finder and the grid (cancelled, no-show and deleted
// appointments free their time). Every write that leaves an appointment active runs it
// inside its write transaction: the appointment handlers and History undo.
// With one writer at a time, two windows saving the same slot get one save
// and one SLOT_TAKEN.
import { sql } from "drizzle-orm";

import { MINUTE_MS } from "../../../src/shared/business-dates";
import { clashes, readScheduleSettings } from "../../../src/shared/schedule";
import { FREEING_APPOINTMENT_STATUSES } from "../../../src/shared/vocabularies";
import { RpcError } from "../lib/rpc-error";
import type { LocalDb } from "./database";
import { settings } from "./schema";

export function assertStaffSlotFree(
  tx: LocalDb,
  appointment: {
    publicId: string;
    personnelId: string | null;
    status: string;
    startMs: number;
    endMs: number;
  },
) {
  if (!appointment.personnelId || FREEING_APPOINTMENT_STATUSES.includes(appointment.status)) return;
  // Read synchronously: History undo runs this inside its synchronous reversal.
  const [row] = tx.select().from(settings).limit(1).all();
  const buffer = row ? readScheduleSettings(row).bufferMinutes * MINUTE_MS : 0;
  // The bound only narrows the read; clashes decides.
  const others = tx.all<{ start: number; end: number; status: string }>(sql`
    SELECT scheduled_start_utc AS start, scheduled_end_utc AS end, status FROM service_appointments
    WHERE personnel_id = ${appointment.personnelId}
      AND public_id <> ${appointment.publicId}
      AND deleted_at IS NULL
      AND scheduled_end_utc > ${appointment.startMs - buffer}`);
  if (others.some((other) => clashes(appointment.startMs, appointment.endMs, other, buffer))) {
    throw new RpcError({
      status: 409,
      code: "SLOT_TAKEN",
      message: "This staff member already has an appointment at that time.",
    });
  }
}
