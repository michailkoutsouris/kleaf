// STA-3: adapters and the window key on RpcError codes, so AGENTS.md names
// every code the worker can raise.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../src");
const AGENTS = readFileSync(join(__dirname, "../../AGENTS.md"), "utf8");

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });

describe("RpcError codes", () => {
  it("are all named in AGENTS.md", () => {
    const codes = new Set(
      sourceFiles(SRC).flatMap((path) =>
        [...readFileSync(path, "utf8").matchAll(/\bcode:\s*"([A-Z][A-Z_]{2,})"/g)].map((m) => m[1]),
      ),
    );
    expect(codes).toContain("VERSION_CONFLICT");
    expect([...codes].filter((code) => !AGENTS.includes(`\`${code}\``)).sort()).toEqual([]);
  });
});
