// The business time zone: one IANA zone per business file, stored in its
// settings, that decides what "today", this month and a business date are.
// The computer's own zone only seeds it when the business file is created.
import { afterEach, describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import type { ChangeSource } from "../../src/routes/types";
import { freshBusinessFile } from "./helpers";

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

    const args = { timeZone: "America/Los_Angeles", clientMutationId: "zone-1" };
    const saved = await call(service, "settings.updateTimeZone", args);
    expect(saved).toMatchObject({ timeZone: "America/Los_Angeles", version: 2 });
    expect(await call(service, "settings.updateTimeZone", args)).toEqual(saved); // a retry writes nothing
    expect(await call(service, "settings.getSettings")).toMatchObject({ timeZone: "America/Los_Angeles", currency: "EUR" });

    await expect(mutate(service, "settings.updateTimeZone", { timeZone: "Mars/Olympus_Mons" })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    const [entry] = (await call(service, "activity.list")).entries;
    expect(entry).toMatchObject({ action: "update", entityType: "settings", changeSource: "desktop", reversible: true });
    await mutate(service, "activity.reverse", { id: entry.id });
    expect((await call(service, "settings.getSettings")).timeZone).toBe("Europe/Berlin");
  });
});
