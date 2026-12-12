import { describe, expect, it } from "vitest";

import { serveRpc } from "@/test/service";
import { updatePersonnel, type Personnel } from "./personnel-storage";

const existing = {
  id: "PER-AAAA0001",
  version: 3,
  firstName: "Maria",
  lastName: "Pappa",
  department: "Workshop",
  email: "maria@example.com",
  notes: "Keys on Fridays",
  employmentType: "full_time",
  employmentStatus: "active",
  bookableServiceIds: [],
  bookableServiceOverrides: {},
} as unknown as Personnel;

/** What the save sent; the service answers with `existing`. */
function sent() {
  const service = serveRpc({ "personnel.upsertPersonnel": existing as never });
  return () => service.sent("personnel.upsertPersonnel")[0];
}

describe("updatePersonnel", () => {
  it("sends a field the edit cleared as cleared, not the old value", async () => {
    const body = sent();
    await updatePersonnel(existing, { firstName: "Maria", department: undefined, email: undefined, notes: undefined });
    expect(body()).toMatchObject({ id: "PER-AAAA0001", expectedVersion: 3, firstName: "Maria" });
    expect(body()).not.toHaveProperty("department");
    expect(body()).not.toHaveProperty("email");
    expect(body()).not.toHaveProperty("notes");
  });

  it("keeps the fields a partial patch leaves out", async () => {
    const body = sent();
    await updatePersonnel(existing, { calendarColor: "#336699" });
    expect(body()).toMatchObject({ department: "Workshop", email: "maria@example.com", notes: "Keys on Fridays", calendarColor: "#336699" });
  });
});
