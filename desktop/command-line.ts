// A business file named on the app's command line: what Explorer's "Open in
// kleaf" verb and the Linux desktop entry start the app with, and what a
// second start hands to the running app (story 18, docs/packaging-spike.md).
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { BUSINESS_FILE } from "../src/shared/business-file";

/**
 * The business file path in `argv`, or null: the first argument after the
 * executable (and, from source, the app's script) that is not a switch nor
 * the value of a macOS user default (`-AppleLocale de_DE`: a single-dash key
 * and its value). Linux file managers pass a file URL; a relative path is
 * taken from `cwd`.
 */
export function businessFileArgument(argv: readonly string[], { defaultApp, cwd }: { defaultApp: boolean; cwd: string }) {
  const isUserDefaultValue = (i: number) => /^-[^-]/.test(argv[i - 1] ?? "");
  const [path] = argv.filter((arg, i) => !arg.startsWith("-") && !isUserDefaultValue(i)).slice(defaultApp ? 2 : 1);
  if (!path) return null;
  return path.startsWith("file:") ? fileURLToPath(path) : resolve(cwd, path);
}

/** A business file is a folder holding its key envelope (ADR-0002). */
export const isBusinessFile = (path: string) => existsSync(join(path, BUSINESS_FILE.envelope));
