// docs/external-effects-registry.md audits every RPC and custom endpoint for
// effects outside the computer. A new RPC or endpoint fails here until the
// registry records what it does outside the computer (usually nothing).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { localRpcHandlers } from "../src/routes/registry";

const registry = readFileSync(join(__dirname, "../../docs/external-effects-registry.md"), "utf8");
const section = (heading: string) => registry.split(`\n## ${heading}\n`)[1]?.split("\n## ")[0] ?? "";
const tableRows = (text: string) => text.split("\n").filter((line) => /^\| `/.test(line));

describe("external-effects registry", () => {
  it("audits every RPC", () => {
    const audited = new Set(
      tableRows(section("RPC audit")).flatMap((row) => {
        const [module, functions = ""] = row.split("|").slice(1).map((cell) => cell.trim());
        return [...functions.matchAll(/`(\w+)`/g)].map(([, name]) => `${module.replaceAll("`", "")}.${name}`);
      }),
    );
    const registered = Object.keys(localRpcHandlers);
    expect(registered.length).toBeGreaterThan(100);
    expect(registered.filter((name) => !audited.has(name))).toEqual([]);
  });

  it("audits every custom endpoint", () => {
    // The UI adapters' routes are path patterns such as /^\/api\/rpc\/…/ in src/local.
    const src = join(__dirname, "../src");
    const prefixes = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .flatMap((path) => [...readFileSync(join(src, path), "utf8").matchAll(/\/\^\\\/api\\\/(\w+)\\\//g)])
      .map(([, segment]) => `/api/${segment}/`);
    expect(prefixes).toContain("/api/rpc/");
    const audit = section("Endpoint audit");
    expect(audit).toContain("`POST /api/rpc/<name>`");
    expect(prefixes.filter((prefix) => !audit.includes(prefix))).toEqual([]);
  });

  it("records every external effect as removed or replaced, naming the ticket that does it", () => {
    const effects = tableRows(section("External effects"));
    expect(effects.length).toBeGreaterThan(10);
    for (const row of effects) expect(row).toMatch(/\| (Removed|Replaced)[^|]*#\d+[^|]*\|\s*$/);
    expect(effects.some((row) => row.startsWith("| `Client-registry transmission`"))).toBe(true);
  });
});
