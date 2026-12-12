import { afterEach, describe, expect, it, vi } from "vitest";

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

function sent() {
  const fetchMock = vi.fn(async () => Response.json(existing));
  vi.stubGlobal("fetch", fetchMock);
  return () => JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as Record<string, unknown>;
}

afterEach(() => vi.unstubAllGlobals());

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
