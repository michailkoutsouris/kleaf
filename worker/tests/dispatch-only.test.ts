// Handlers are reached only through a dispatcher, which validates the
// arguments with their zod schema, tells reads from mutations and attributes
// the change in History. The old in-app assistant called them directly and
// skipped all of that; this keeps any later caller (the MCP bridge included)
// on dispatch.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../src");

const DISPATCHERS = [
  "local/service.ts", // the local service's dispatch
  "index.ts", // the web-era Worker's /api/rpc, deleted with the Worker
];

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });

const importsHandlerTable = (source: string) =>
  /import\s*\{[^}]*\b\w*Handlers\b[^}]*\}\s*from\s*["'](?:\.\.?\/)+routes\//.test(source);

describe("handler entry points", () => {
  it("lets only the dispatchers take the RPC handler tables", () => {
    const callers = sourceFiles(SRC)
      .map((path) => relative(SRC, path))
      .filter((path) => !path.startsWith("routes/") && !DISPATCHERS.includes(path))
      .filter((path) => importsHandlerTable(readFileSync(join(SRC, path), "utf8")));

    expect(callers).toEqual([]);
  });
});
