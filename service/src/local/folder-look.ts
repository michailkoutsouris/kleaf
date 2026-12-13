// How the file manager shows a business file on Windows and Linux, where it
// is a plain folder (story 18, docs/packaging-spike.md item 1): the app's icon
// and the type name. macOS needs none of this: there the folder is a document
// package of the app's own type. These files sit beside the encrypted
// database and hold no records, only the icon and the type name.
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { BUSINESS_FILE_TYPE_NAME, LINUX_ICON_NAME } from "../../../desktop/layout.mjs";

const run = promisify(execFile);

/** The file in a business file folder that this OS's file manager reads the icon and type name from, if any. */
export const FOLDER_LOOK_FILE = ({ win32: "desktop.ini", linux: ".directory" } as Partial<Record<NodeJS.Platform, string>>)[
  process.platform
];

/** Gives the business file folder at `path` the app's icon and type name, where the OS reads them from the folder. */
export async function markBusinessFileFolder(path: string) {
  if (process.platform === "win32") {
    // Explorer: desktop.ini, UTF-16 with a byte-order mark so the program's path may hold any
    // character. The icon is the running program's: in the desktop app, the installed kleaf.exe.
    const ini = join(path, FOLDER_LOOK_FILE!);
    const text = `[.ShellClassInfo]\r\nIconResource=${process.execPath},0\r\nInfoTip=${BUSINESS_FILE_TYPE_NAME}\r\n`;
    await writeFile(ini, `\ufeff${text}`, "utf16le");
    // Explorer reads desktop.ini only in a system (or read-only) folder; hidden + system keeps it out of sight.
    // System rather than read-only, which would stop programs deleting the folder.
    await run("attrib", ["+h", "+s", ini]);
    await run("attrib", ["+s", path]);
  } else if (process.platform === "linux") {
    // KDE's file managers. The icon is the one the deb and rpm install (linux.executableName).
    await writeFile(join(path, FOLDER_LOOK_FILE!), `[Desktop Entry]\nIcon=${LINUX_ICON_NAME}\nComment=${BUSINESS_FILE_TYPE_NAME}\n`);
  }
}
