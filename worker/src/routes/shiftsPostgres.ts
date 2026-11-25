// shortcut: the web-era shift query for the accountant export, still on
// Postgres. "Accountant CSV export: separators, currencies and recorded fiscal
// documents" ports the export onto the business file and switches it to
// ./shifts; delete this file then.
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client";
import { personnel, workShifts } from "../db/schema";
import { shiftResponse } from "./shifts";

/** Shifts in a date range, with each staff member's name (for the accountant hours CSV). */
export async function listShiftsInRange(db: Db, orgId: string, from: string, to: string) {
  const [rows, people] = await Promise.all([
    db
      .select()
      .from(workShifts)
      .where(
        and(
          eq(workShifts.organizationId, orgId),
          isNull(workShifts.deletedAt),
          gte(workShifts.date, from),
          lte(workShifts.date, to),
        ),
      ),
    db
      .select({ publicId: personnel.publicId, fullName: personnel.fullName })
      .from(personnel)
      .where(eq(personnel.organizationId, orgId)),
  ]);
  const names = new Map(people.map((r) => [r.publicId, r.fullName]));
  return rows
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
    .map((r) => shiftResponse(r, names.get(r.personnelPublicId)));
}
