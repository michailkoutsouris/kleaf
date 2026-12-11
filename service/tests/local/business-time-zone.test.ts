// The business time zone: one IANA zone per business file, stored in its
// settings, that decides what "today", this month and a business date are.
// The computer's own zone only seeds it when the business file is created.
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LocalService } from "../../src/local/service";
import type { ChangeSource } from "../../src/routes/types";
import { freshBusinessFile, changeSettings } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}, source: ChangeSource = "desktop") =>
  service.dispatch(name, args, source) as Promise<any>;

const mutate = (service: LocalService, name: string, args: Record<string, unknown>, source: ChangeSource = "desktop") =>
  call(service, name, { clientMutationId: crypto.randomUUID(), ...args }, source);

/** Runs as if the computer were set to `zone` (Node re-reads TZ when it changes). */
function computerZone(zone: string) {
  process.env.TZ = zone;
}

const computerZoneAtStart = process.env.TZ;
afterEach(() => {
  if (computerZoneAtStart === undefined) delete process.env.TZ;
  else process.env.TZ = computerZoneAtStart;
});

describe("the business time zone", () => {
  it("is the computer's zone when the business file is created, and stays with the file", async () => {
    computerZone("Asia/Tokyo");
    const { service } = await freshBusinessFile();

    computerZone("America/Los_Angeles"); // the file moved to another computer
    expect(await call(service, "settings.getSettings")).toMatchObject({ timeZone: "Asia/Tokyo", version: 1 });
  });

  it("is changed by the owner through dispatch, recorded in History and undone from it", async () => {
    computerZone("Europe/Berlin");
    const { service } = await freshBusinessFile();

    const args = { timeZone: "America/Los_Angeles", clientMutationId: "zone-1", expectedVersion: 1 };
    const saved = await call(service, "settings.updateTimeZone", args);
    expect(saved).toMatchObject({ timeZone: "America/Los_Angeles", version: 2 });
    expect(await call(service, "settings.updateTimeZone", args)).toEqual(saved); // a retry writes nothing
    expect(await call(service, "settings.getSettings")).toMatchObject({ timeZone: "America/Los_Angeles", currency: "EUR" });

    await expect(changeSettings(service, "settings.updateTimeZone", { timeZone: "Mars/Olympus_Mons" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    const [entry] = (await call(service, "activity.list")).entries;
    expect(entry).toMatchObject({ action: "update", entityType: "settings", changeSource: "desktop", reversible: true });
    await mutate(service, "activity.reverse", { id: entry.id });
    expect((await call(service, "settings.getSettings")).timeZone).toBe("Europe/Berlin");
  });
});

// A fixed clock at 23:30 business time on the last evening of a month, with
// the computer on UTC: the business date is the local one, not UTC's.
describe.each([
  // Ahead of UTC (+13:00 in summer): its midnight is the previous UTC day.
  { zone: "Pacific/Auckland", octoberEvening: "2026-10-31T10:30:00Z", novemberMorning: "2026-10-31T11:30:00Z", novemberEvening: "2026-11-30T10:30:00Z" },
  // Behind UTC (−08:00): its 23:30 is already the next UTC day.
  { zone: "America/Los_Angeles", octoberEvening: "2026-11-01T06:30:00Z", novemberMorning: "2026-11-01T07:30:00Z", novemberEvening: "2026-12-01T07:30:00Z" },
])("in $zone at 23:30", ({ zone, octoberEvening, novemberMorning, novemberEvening }) => {
  afterEach(() => vi.useRealTimers());

  it("customers count as new in the business month they were added in, which starts and ends at local midnight", async () => {
    computerZone("UTC");
    const { service } = await freshBusinessFile();
    await changeSettings(service, "settings.updateTimeZone", { timeZone: zone });
    vi.useFakeTimers({ toFake: ["Date"] });
    const addAt = async (instant: string, fullName: string) => {
      vi.setSystemTime(new Date(instant));
      await mutate(service, "customers.upsertCustomer", { fullName, country: "GRC" });
    };

    await addAt(octoberEvening, "Added on 31 October at 23:30"); // 31 October, local
    await addAt(novemberMorning, "Added on 1 November at 00:30");
    await addAt(novemberEvening, "Added on 30 November at 23:30");

    vi.setSystemTime(new Date(novemberEvening));
    expect(await call(service, "customers.getCustomerStats")).toMatchObject({ total_customers: 3, new_this_month: 2 });
  });
});
