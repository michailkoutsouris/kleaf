// Worked shifts on the business file, through the local service's dispatch.
import { describe, expect, it } from "vitest";

import { computeShiftHours } from "../../src/routes/shifts";
import { call, freshBusinessFile, inspect } from "./helpers";

/** A business file with a location and one staff member, Nikos Mastoras. */
async function withStaffMember() {
  const file = await freshBusinessFile();
  await call(file.service, "locations.upsertLocation", { name: "Shop", type: "store", clientMutationId: "l1" });
  const person = await call(file.service, "personnel.upsertPersonnel", {
    firstName: "Nikos",
    lastName: "Mastoras",
    employmentType: "full_time",
    employmentStatus: "active",
    clientMutationId: "p1",
  });
  return { ...file, personId: person.publicId as string };
}

describe("shift hours", () => {
  it("are start to end minus the break, overnight shifts rolling over, to 2 decimals", () => {
    expect(computeShiftHours("09:00", "17:00", 30)).toBe(7.5);
    expect(computeShiftHours("22:00", "06:00", 0)).toBe(8);
    expect(computeShiftHours("09:00", "17:20", 0)).toBe(8.33);
    expect(() => computeShiftHours("09:00", "09:30", 60)).toThrow(/break/);
  });
});

describe("shifts", () => {
  it("are created, replayed, listed by date, edited and deleted", async () => {
    const { service, path, personId } = await withStaffMember();
    expect(personId).toMatch(/^PER-/);

    const args = { personnelId: personId, date: "2026-07-06", startTime: "09:00", endTime: "17:00", breakMinutes: 30, clientMutationId: "s1" };
    const s1 = await call(service, "shifts.upsertShift", args);
    expect(s1.id).toMatch(/^WSH-/);
    expect(s1).toMatchObject({ personnelId: personId, personName: "Nikos Mastoras", hours: 7.5, breakMinutes: 30 });
    expect(await call(service, "shifts.upsertShift", args)).toEqual(s1);
    // An omitted break is the default half hour.
    const s2 = await call(service, "shifts.upsertShift", { personnelId: personId, date: "2026-07-07", startTime: "22:00", endTime: "06:00", clientMutationId: "s2" });
    expect(s2).toMatchObject({ breakMinutes: 30, hours: 7.5 });

    const list = await call(service, "shifts.listShifts", { from: "2026-07-01", to: "2026-07-31" });
    expect(list.map((s: any) => [s.date, s.hours])).toEqual([
      ["2026-07-06", 7.5],
      ["2026-07-07", 7.5],
    ]);
    expect(await call(service, "shifts.listShifts", { from: "2026-07-07", to: "2026-07-07" })).toHaveLength(1);
    expect(await call(service, "shifts.listShifts", { from: "2026-07-01", to: "2026-07-31", personnelId: "PER-OTHER000" })).toEqual([]);

    const edited = await call(service, "shifts.upsertShift", {
      id: s1.id, expectedVersion: s1.version, personnelId: personId, date: "2026-07-06", startTime: "08:00", endTime: "16:00", breakMinutes: 0, clientMutationId: "s1-edit",
    });
    expect(edited).toMatchObject({ id: s1.id, hours: 8 });
    // An edit that leaves the break out keeps the shift's own.
    expect(
      await call(service, "shifts.upsertShift", {
        id: s2.id, expectedVersion: s2.version, personnelId: personId, date: "2026-07-07", startTime: "21:00", endTime: "06:00", clientMutationId: "s2-edit",
      }),
    ).toMatchObject({ breakMinutes: 30, hours: 8.5 });

    expect(await call(service, "shifts.deleteShift", { id: s1.id, clientMutationId: "d1" })).toEqual({ success: true });
    expect(await call(service, "shifts.deleteShift", { id: s1.id, clientMutationId: "d1" })).toEqual({ success: true });
    expect(await call(service, "shifts.listShifts", { from: "2026-07-01", to: "2026-07-31" })).toHaveLength(1);

    const db = await inspect(path);
    expect(db.all("SELECT public_id, hours, version, deleted_at IS NOT NULL AS deleted FROM work_shifts ORDER BY date")).toEqual([
      { public_id: s1.id, hours: 8, version: 3, deleted: 1 },
      { public_id: s2.id, hours: 8.5, version: 2, deleted: 0 },
    ]);
  });

  it("refuse a bad time, an unknown staff member and a stale version", async () => {
    const { service, personId } = await withStaffMember();
    const shift = { personnelId: personId, date: "2026-07-08", startTime: "09:00", endTime: "17:00" };

    await expect(call(service, "shifts.upsertShift", { ...shift, startTime: "25:00", clientMutationId: "s-bad" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(
      call(service, "shifts.upsertShift", { ...shift, personnelId: "PER-NOPE0000", clientMutationId: "s-bad2" }),
    ).rejects.toMatchObject({ status: 404, code: "RECORD_NOT_FOUND", message: "Personnel not found" });

    const created = await call(service, "shifts.upsertShift", { ...shift, clientMutationId: "s3" });
    await call(service, "shifts.upsertShift", { ...shift, id: created.id, endTime: "18:00", expectedVersion: 1, clientMutationId: "s3-edit" });
    await expect(
      call(service, "shifts.upsertShift", { ...shift, id: created.id, endTime: "19:00", expectedVersion: 1, clientMutationId: "s3-stale" }),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT", details: { expectedVersion: 1, currentVersion: 2 } });
    await expect(
      call(service, "shifts.deleteShift", { id: created.id, expectedVersion: 1, clientMutationId: "s3-del" }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await call(service, "shifts.listShifts", { from: "2026-07-08", to: "2026-07-08" }))[0]).toMatchObject({ endTime: "18:00", breakMinutes: 30, hours: 8.5 });
  });

  it("show in History with the desktop app as change source, and undo from there", async () => {
    const { service, personId } = await withStaffMember();
    const range = { from: "2026-07-01", to: "2026-07-31" };
    const shift = { personnelId: personId, date: "2026-07-06", startTime: "09:00", endTime: "17:00", breakMinutes: 30 };
    const created = await call(service, "shifts.upsertShift", { ...shift, clientMutationId: crypto.randomUUID() });
    await call(service, "shifts.upsertShift", { ...shift, id: created.id, expectedVersion: created.version, endTime: "18:00", clientMutationId: crypto.randomUUID() });
    await call(service, "shifts.deleteShift", { id: created.id, clientMutationId: crypto.randomUUID() });

    const entries = ((await call(service, "activity.list")).entries as any[]).filter((e) => e.entityType === "work_shift").reverse();
    expect(entries.map((e) => [e.action, e.changeSource, e.reversible, e.entityId])).toEqual([
      ["create", "desktop", true, created.id],
      ["update", "desktop", true, created.id],
      ["delete", "desktop", true, created.id],
    ]);
    expect(entries[0].entityLabel).toBe("2026-07-06 09:00–17:00");
    const undo = (id: string) => call(service, "activity.reverse", { id, clientMutationId: crypto.randomUUID() });

    expect(await undo(entries[2].id)).toEqual({ reversed: true });
    expect(await call(service, "shifts.listShifts", range)).toEqual([expect.objectContaining({ id: created.id, endTime: "18:00", hours: 8.5 })]);
    expect(await undo(entries[1].id)).toEqual({ reversed: true });
    expect(await call(service, "shifts.listShifts", range)).toEqual([expect.objectContaining({ id: created.id, endTime: "17:00", hours: 7.5 })]);
    expect(await undo(entries[0].id)).toEqual({ reversed: true });
    expect(await call(service, "shifts.listShifts", range)).toEqual([]);
  });

  // The window writes the hours CSV from these rows, naming the staff member
  // (src/features/invoicing/accountant-export.test.ts).
  it("are in the accountant export with each staff member's name and total hours", async () => {
    const { service, personId } = await withStaffMember();
    const shift = (date: string, startTime: string, endTime: string, breakMinutes: number) =>
      call(service, "shifts.upsertShift", { personnelId: personId, date, startTime, endTime, breakMinutes, clientMutationId: crypto.randomUUID() });
    await shift("2026-06-02", "09:00", "17:00", 30);
    await shift("2026-06-03", "22:00", "06:00", 0);
    await shift("2026-07-01", "09:00", "13:00", 0);

    const exp = await call(service, "accountant.getExport", { from: "2026-06-01", to: "2026-06-30" });

    expect(exp.shifts.map((s: any) => [s.date, s.personName, s.hours])).toEqual([
      ["2026-06-02", "Nikos Mastoras", 7.5],
      ["2026-06-03", "Nikos Mastoras", 8],
    ]);
    expect(exp.hoursRows).toEqual([{ personName: "Nikos Mastoras", shifts: 2, hours: 15.5 }]);
  });
});
