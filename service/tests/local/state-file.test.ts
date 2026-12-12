// The small JSON state files (backups.json beside a business file, the desktop's
// desktop-settings.json and keyring.json): a save is all or nothing, saves never
// lose each other's fields, and a damaged file is an error, not a reset.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createJsonFile } from "../../src/lib/state-file";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "kleaf-json-file-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe("a settings file", () => {
  it("reads as empty only before anything is saved", async () => {
    const settings = createJsonFile<{ on?: boolean }>(join(folder, "settings.json"));
    expect(await settings.read()).toEqual({});
    // A damaged file would otherwise silently turn every setting back to its default.
    await writeFile(join(folder, "settings.json"), '{"on": fal');
    await expect(settings.read()).rejects.toThrow(SyntaxError);
  });

  it("keeps every field of saves made at the same time", async () => {
    const settings = createJsonFile<Record<string, number>>(join(folder, "settings.json"));
    await Promise.all(Array.from({ length: 20 }, (_, i) => settings.update({ [`field${i}`]: i })));
    expect(Object.keys(await settings.read())).toHaveLength(20);
  });

  it("replaces the file whole, never writing into it in place", async () => {
    const file = join(folder, "settings.json");
    const settings = createJsonFile<{ updateCheck?: boolean; lastBusinessFile?: string }>(file);
    await settings.update({ updateCheck: false });
    await settings.write({ updateCheck: false, lastBusinessFile: "/x.kleaf" });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ updateCheck: false, lastBusinessFile: "/x.kleaf" });
    // A left-over temporary file from a save cut short changes nothing that was saved.
    await writeFile(join(folder, ".settings.json.partial"), "{");
    expect(await settings.read()).toEqual({ updateCheck: false, lastBusinessFile: "/x.kleaf" });
  });
});
