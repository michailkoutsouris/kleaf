// The Linux glibc floor: the newest GLIBC_ and GLIBCXX_ symbol versions Electron and the SQLite
// module need, from the installed deb's files.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { LINUX_ROOT } from "./install";
import { recordMeasurements as record } from "./measurements";

/** The newest of `versions` ("2.17", "2.28"…), compared as numbers; null when there are none. */
const newest = (versions: (string | null)[]) =>
  (versions.filter(Boolean) as string[]).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1) ?? null;

/** The newest GLIBC_ and GLIBCXX_ symbol versions an ELF file needs. */
function glibcNeeds(file: string) {
  const symbols = execFileSync("objdump", ["-T", file], { encoding: "utf8", maxBuffer: 1 << 28 });
  const needed = (prefix: string) => newest([...new Set(symbols.match(new RegExp(`${prefix}_[0-9.]+`, "g")) ?? [])].map((v) => v.slice(prefix.length + 1)));
  return { glibc: needed("GLIBC"), glibcxx: needed("GLIBCXX") };
}

export async function glibc() {
  const root = LINUX_ROOT;
  const elf = (path: string) => readFileSync(path).subarray(0, 4).toString("latin1") === "\x7fELF";
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => statSync(path).size > 4 && elf(path));
  const addon = files.filter((path) => path.endsWith(".node"));
  const electron = files.filter((path) => !path.endsWith(".node"));
  const floor = (list: string[]) => {
    const needs = Object.fromEntries(list.map((path) => [path.slice(root.length + 1), glibcNeeds(path)]));
    const max = (key: "glibc" | "glibcxx") => newest(Object.values(needs).map((n) => n[key]));
    return { glibc: max("glibc"), glibcxx: max("glibcxx"), files: needs };
  };
  const result = { electron: floor(electron), sqliteModule: floor(addon) };
  await record({ glibcFloor: result });
  console.log(JSON.stringify({ electron: { glibc: result.electron.glibc, glibcxx: result.electron.glibcxx }, sqliteModule: { glibc: result.sqliteModule.glibc, glibcxx: result.sqliteModule.glibcxx } }));
}
