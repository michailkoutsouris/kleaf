// Seam 1: the tools an agent grant allows, run through the local service's
// dispatch with the grant's change source (spec story 131, catalog part). v1
// has one tool, catalog search, and its results carry no cost or selling
// prices. The concurrency cases put an agent's read beside a revoke, a lock
// and a window's save.
import { describe, expect, it } from "vitest";

import { AGENT_TOOLS, runAgentTool } from "../../src/local/agent-tools";
import type { LocalService } from "../../src/local/service";
import { freshBusinessFile } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, { clientMutationId: crypto.randomUUID(), ...args }, "desktop") as Promise<any>;

const grantToken = async (service: LocalService, agentName = "Claude Desktop") =>
  ((await call(service, "agentGrants.createGrant", { agentName })) as { id: string; token: string });

const search = (service: LocalService, token: string, input: Record<string, unknown>) =>
  runAgentTool(service, { token, tool: "search_catalog", input }) as Promise<Array<Record<string, unknown>>>;

/** A business file with a location and a few catalog items that have prices and a supplier cost. */
async function catalogFile() {
  const file = await freshBusinessFile();
  await call(file.service, "locations.upsertLocation", { name: "Shop", type: "store" });
  const save = (customName: string, extra: Record<string, unknown> = {}) =>
    call(file.service, "catalog.upsertCatalogItem", {
      customName,
      defaultPrice: 12.5,
      vatRate: 24,
      itemType: "product",
      manualTemplate: { templateName: customName },
      ...extra,
    });
  const coffee = await save("Ελληνικός καφές", { unitLabel: "pcs" });
  const beans = await save("Coffee beans 1kg", { manualTemplate: { categoryCode: "10.83", categoryLabel: "Coffee processing", templateName: "Beans" } });
  const repair = await save("Espresso machine repair", { itemType: "service", unitLabel: "hour", defaultPrice: 40 });
  return { ...file, coffee, beans, repair };
}

describe("the agent's catalog search", () => {
  it("is the only tool, and is marked read-only", () => {
    expect(AGENT_TOOLS.map((tool) => [tool.name, tool.annotations])).toEqual([
      ["search_catalog", { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }],
    ]);
  });

  it("finds items by name or classification, in any letter case and without accents", async () => {
    const { service, coffee, beans, repair } = await catalogFile();
    const { token } = await grantToken(service);

    expect((await search(service, token, { query: "COFFEE" })).map((item) => item.id)).toEqual([beans.id]);
    expect((await search(service, token, { query: "καφες" })).map((item) => item.id)).toEqual([coffee.id]);
    expect((await search(service, token, { query: "processing" })).map((item) => item.id)).toEqual([beans.id]);
    expect(await search(service, token, { query: "espresso" })).toEqual([
      { id: repair.id, name: "Espresso machine repair", itemType: "service", unit: "hour", category: null, isActive: true },
    ]);
  });

  it("returns no cost or selling prices, and at most the limit asked for", async () => {
    const { service } = await catalogFile();
    const { token } = await grantToken(service);

    const all = await search(service, token, {});
    expect(all).toHaveLength(3);
    expect(JSON.stringify(all)).not.toMatch(/price|cost|12\.5|"40"|:40\b/i);
    expect(await search(service, token, { query: "", limit: 2 })).toHaveLength(2);
    await expect(search(service, token, { limit: 10_000 })).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("is refused without a grant, and for an unknown tool", async () => {
    const { service } = await catalogFile();
    const { token } = await grantToken(service);

    await expect(search(service, "", { query: "coffee" })).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });
    await expect(runAgentTool(service, { token, tool: "list_customers", input: {} })).rejects.toMatchObject({
      code: "TOOL_NOT_FOUND",
    });
  });
});

/** Waits `ticks` event-loop turns, then `turns` microtask turns. */
async function after(ticks: number, turns: number) {
  for (let i = 0; i < ticks; i++) await new Promise((resolve) => setImmediate(resolve));
  for (let i = 0; i < turns; i++) await Promise.resolve();
}

// An agent's call crosses event-loop and microtask turns (the token check,
// the read). Acting after every combination lands before, inside and after it.
const POINTS = [0, 1, 2].flatMap((ticks) => Array.from({ length: 21 }, (_, turns) => [ticks, turns] as const));

describe("an agent's read beside the window", () => {
  it("is refused from the next call once its grant is revoked mid-request", async () => {
    const { service } = await catalogFile();
    for (const [ticks, turns] of POINTS) {
      const grant = await grantToken(service);
      const read = search(service, grant.token, { query: "coffee" });
      await after(ticks, turns);
      await call(service, "agentGrants.revokeGrant", { id: grant.id });
      // The call in flight may finish; it never returns another item.
      await read.then(
        (items) => expect(items.map((item) => item.name)).toEqual(["Coffee beans 1kg"]),
        (error) => expect(error).toMatchObject({ code: "AGENT_GRANT_REFUSED" }),
      );
      await expect(search(service, grant.token, { query: "coffee" })).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });
    }
  });

  it("answers the locked error and no data when the business file locks during the read", async () => {
    const { service, recoveryKey } = await catalogFile();
    const { token } = await grantToken(service);
    const outcomes: string[] = [];
    for (const [ticks, turns] of POINTS) {
      const read = search(service, token, { query: "coffee" });
      await after(ticks, turns);
      await service.lock();
      const outcome = await read.then(
        (items) => items,
        (error) => error,
      );
      // Either the read was done before the lock, or it gets the locked error and nothing it read.
      if (Array.isArray(outcome)) expect(outcome.map((item) => item.name)).toEqual(["Coffee beans 1kg"]);
      else expect(outcome).toMatchObject({ code: "LOCKED", status: 423 });
      outcomes.push(Array.isArray(outcome) ? "read" : "locked");
      await service.unlock({ recoveryKey });
    }
    // A lock right after the call started always wins, and the sweep reached both sides.
    expect(outcomes[0]).toBe("locked");
    expect(new Set(outcomes)).toEqual(new Set(["read", "locked"]));
  });

  it("gives nothing once the lock has been asked for, before the read has run its query", async () => {
    const { service, recoveryKey } = await catalogFile();
    const { token } = await grantToken(service);
    const { changeSource } = await service.authorizeAgent(token);

    // The read starts, then the lock comes before its query has run.
    const read = service.dispatch("catalog.searchCatalog", { query: "coffee" }, changeSource);
    const locking = service.lock();

    await expect(read).rejects.toMatchObject({ code: "LOCKED", status: 423 });
    await locking;
    await service.unlock({ recoveryKey });
  });

  it("loses no write of a window saving the same records, and reads them before or after the save", async () => {
    const { service, beans } = await catalogFile();
    const { token } = await grantToken(service);
    const seen = new Set<string>();
    let current = beans as { customName: string; version: number };
    for (const readFirst of [true, false]) {
      for (const [ticks, turns] of POINTS) {
        const before = current.customName;
        const next = `Coffee beans ${readFirst ? "r" : "s"}${ticks}.${turns}`;
        const save = () =>
          call(service, "catalog.upsertCatalogItem", {
            id: beans.id,
            templateId: beans.templateId,
            customName: next,
            expectedVersion: current.version,
          });
        const read = () => search(service, token, { query: "coffee beans" });
        const first = readFirst ? read() : save();
        await after(ticks, turns);
        const second = readFirst ? save() : read();
        const [items, saved] = (readFirst ? [await first, await second] : [await second, await first]) as [
          Array<{ name: string }>,
          typeof current,
        ];
        expect(saved.customName).toBe(next);
        expect([before, next]).toContain(items[0]!.name);
        seen.add(items[0]!.name === before ? "before" : "after");
        current = saved;
      }
    }
    expect(seen).toEqual(new Set(["before", "after"]));
    // Every save landed once, in order: none was lost to the reads.
    expect(await call(service, "catalog.getCatalogItem", { id: beans.id })).toMatchObject({
      customName: current.customName,
      version: 2 * POINTS.length + 1,
    });
  });
});
