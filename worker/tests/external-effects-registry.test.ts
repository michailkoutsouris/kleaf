// docs/external-effects-registry.md audits every RPC and custom endpoint for
// effects outside the computer. A new RPC or endpoint fails here until the
// registry records what it does outside the computer (usually nothing).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { localRpcHandlers, rpcHandlers } from "../src/routes/registry";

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
    const registered = Object.keys({ ...rpcHandlers, ...localRpcHandlers });
    expect(registered.length).toBeGreaterThan(100);
    expect(registered.filter((name) => !audited.has(name))).toEqual([]);
  });

  it("has no public booking page or appointment confirmation email left", () => {
    expect(registry).not.toMatch(/emailServiceAppointmentConfirmation|\/api\/booking/);
  });

  it("has no payment reminder email left", () => {
    expect(registry).not.toMatch(/sendReminder/);
  });

  it("has no share links left", () => {
    expect(registry).not.toMatch(/`share`|share\.(createLink|listLinks|revokeLink)|\/api\/share/);
  });

  it("has no invoice email left: the window saves the PDF and opens a mailto draft", () => {
    expect(Object.keys({ ...rpcHandlers, ...localRpcHandlers })).not.toContain("invoices.emailInvoice");
    expect(registry).not.toMatch(/emailInvoice/);
  });

  it("has no tax-authority transmission left: recorded fiscal documents are entered by the owner", () => {
    const registered = Object.keys({ ...rpcHandlers, ...localRpcHandlers });
    expect(registered.filter((name) => /^mydata\.|submitEntry/.test(name))).toEqual([]);
    expect(section("RPC audit")).not.toMatch(/`mydata`|submitInvoice|cancelInvoice|saveCredentials|listTransmissions|submitEntry/);
    expect(registered).toEqual(expect.arrayContaining(["fiscalDocuments.upsertFiscalDocument", "fiscalDocuments.deleteFiscalDocument"]));
  });

  it("has no scheduled report or alert email left", () => {
    expect(Object.keys({ ...rpcHandlers, ...localRpcHandlers }).filter((name) => name.startsWith("schedules."))).toEqual([]);
    expect(section("RPC audit")).not.toMatch(/`schedules`|saveSchedule|runNow/);
  });

  it("audits every custom endpoint", () => {
    const src = join(__dirname, "../src");
    const endpoints = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .flatMap((path) => [...readFileSync(join(src, path), "utf8").matchAll(/\bapp\.(get|post|put|delete)\(\s*"([^"]+)"/g)])
      .map(([, method, path]) => `${method.toUpperCase()} ${path}`);
    expect(endpoints).toContain("POST /api/rpc/:name");
    const audit = section("Endpoint audit");
    expect(endpoints.filter((endpoint) => !audit.includes(`\`${endpoint}\``))).toEqual([]);
  });

  it("records every external effect as removed or replaced, naming the ticket that does it", () => {
    const effects = tableRows(section("External effects"));
    expect(effects.length).toBeGreaterThan(10);
    for (const row of effects) expect(row).toMatch(/\| (Removed|Replaced)[^|]*#\d+[^|]*\|\s*$/);
    expect(effects.some((row) => row.startsWith("| `Client-registry transmission`"))).toBe(true);
  });
});
