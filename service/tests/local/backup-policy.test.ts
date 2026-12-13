import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { createBackups } from "../../src/local/backup";
import type { Connection } from "../../src/local/database";
import type { KeyEnvelope } from "../../src/local/envelope";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { tempFolder } from "./helpers";

// The policy alone, with no business file open: nothing here reaches the database.
const reader = {} as Connection;
const envelope = {} as KeyEnvelope;
const now = () => new Date("2026-12-12T10:00:00");

describe("a business file's backup policy", () => {
  it("writes no automatic backup until a backup folder is chosen, and refuses a folder that is not there", async () => {
    const path = await tempFolder();
    const backups = await createBackups(path, { now, existing: false });

    expect(await backups.atClose(reader, envelope, true)).toBeNull();
    await expect(backups.onDemand(reader, envelope)).rejects.toMatchObject({ code: "NO_BACKUP_FOLDER" });
    await expect(backups.setFolder(join(path, "missing"))).rejects.toMatchObject({ code: "BACKUP_FOLDER_UNAVAILABLE" });
    expect(backups.status()).toEqual({ folder: null, last: null });
  });

  it("keeps the chosen folder beside the business file, and refuses settings it can't read", async () => {
    const path = await tempFolder();
    const folder = join(path, "backups");
    await mkdir(folder);
    await (await createBackups(path, { now, existing: false })).setFolder(folder);
    expect((await createBackups(path, { now, existing: true })).status().folder).toBe(folder);

    await writeFile(join(path, BUSINESS_FILE.backups), "{ not json");
    await expect(createBackups(path, { now, existing: true })).rejects.toMatchObject({ code: "BACKUP_SETTINGS_DAMAGED" });
  });
});
