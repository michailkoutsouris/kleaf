// Story 18 on Windows and Linux (docs/packaging-spike.md, item 1): a business
// file is a folder there, so creating or restoring one gives the folder the
// app's icon and type name in the file manager. These run on the OS they
// describe; CI's desktop workflow runs this file on every target.
import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BUSINESS_FILE_TYPE_NAME, LINUX_ICON_NAME } from "../../../desktop/layout.mjs";
import { BUSINESS_FILE } from "../../../src/shared/business-file";
import { freshBusinessFile, PASSPHRASE, tempFolder } from "./helpers";

/** A business file made by `create`, and one made by `restore` from its backup. */
async function createdAndRestored() {
  const { service, path } = await freshBusinessFile();
  await service.setBackupFolder(await tempFolder());
  const backup = await service.backUp();
  const restored = join(await tempFolder(), "Restored business.kleaf");
  await service.restore(backup.path!, { passphrase: PASSPHRASE }, restored);
  await service.lock();
  return [path, restored];
}

/** The folder's files, less the backup settings a backup folder adds. */
const filesIn = async (path: string) => (await readdir(path)).filter((name) => name !== BUSINESS_FILE.backups).sort();

/**
 * The attribute letters Windows keeps for `path`, e.g. "ASH" for a hidden system file. Read with
 * attrib, not PowerShell, which takes up to 40 seconds to start on the Windows arm64 runner.
 */
const windowsAttributes = (path: string) =>
  execFileSync("attrib", [path], { encoding: "utf8" })
    .match(/^(.*?)[A-Za-z]:\\/)![1]
    .replace(/\s/g, "");

describe("a business file folder in the file manager", () => {
  it.runIf(process.platform === "win32")(
    "on Windows, gets a hidden desktop.ini with the app's icon and type name, in a folder Explorer reads it from",
    async () => {
      for (const path of await createdAndRestored()) {
        const ini = await readFile(join(path, "desktop.ini"));
        // UTF-16 with a byte-order mark, so the program's path may hold any character.
        expect(ini.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xfe]));
        expect(ini.subarray(2).toString("utf16le")).toBe(
          `[.ShellClassInfo]\r\nIconResource=${process.execPath},0\r\nInfoTip=${BUSINESS_FILE_TYPE_NAME}\r\n`,
        );
        expect(windowsAttributes(join(path, "desktop.ini"))).toMatch(/^(?=.*S)(?=.*H)/);
        expect(windowsAttributes(path)).toContain("S");
        // Beside the encrypted database, never in it; and only these files.
        expect(await filesIn(path)).toEqual([BUSINESS_FILE.database, BUSINESS_FILE.envelope, "desktop.ini"].sort());
      }
    },
  );

  it.runIf(process.platform === "linux")("on Linux, gets a .directory file with the app's icon and type name for KDE", async () => {
    for (const path of await createdAndRestored()) {
      expect(await readFile(join(path, ".directory"), "utf8")).toBe(
        `[Desktop Entry]\nIcon=${LINUX_ICON_NAME}\nComment=${BUSINESS_FILE_TYPE_NAME}\n`,
      );
      expect(await filesIn(path)).toEqual([BUSINESS_FILE.database, BUSINESS_FILE.envelope, ".directory"].sort());
    }
  });

  it.runIf(process.platform === "darwin")("on macOS, gets nothing: the folder is already a document package", async () => {
    for (const path of await createdAndRestored()) {
      expect(await filesIn(path)).toEqual([BUSINESS_FILE.database, BUSINESS_FILE.envelope].sort());
    }
  });
});
