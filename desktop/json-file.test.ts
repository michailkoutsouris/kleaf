// The settings files in the user-data folder (desktop-settings.json,
// keyring.json): a save is all or nothing, and saves never lose each other's fields.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createJsonFile } from "./json-file";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "korvin-json-file-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe("a settings file", () => {
  it("reads as empty before anything is saved, or when it can't be read", async () => {
    const settings = createJsonFile<{ on?: boolean }>(join(folder, "settings.json"));
    expect(await settings.read()).toEqual({});
    await writeFile(join(folder, "settings.json"), '{"on": fal');
    expect(await settings.read()).toEqual({});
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
    await settings.write({ updateCheck: false, lastBusinessFile: "/x.korvin" });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ updateCheck: false, lastBusinessFile: "/x.korvin" });
    // A left-over temporary file from a save cut short changes nothing that was saved.
    await writeFile(`${file}.tmp`, "{");
    expect(await settings.read()).toEqual({ updateCheck: false, lastBusinessFile: "/x.korvin" });
  });
});
