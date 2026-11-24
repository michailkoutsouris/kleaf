import type { AddressInfo } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";

import { createHttpAdapter } from "../../src/local/http-adapter";
import { freshBusinessFile, inspect } from "./helpers";

/** The dev HTTP adapter on a free localhost port, over a fresh business file. */
async function adapter() {
  const file = await freshBusinessFile();
  const server = createHttpAdapter(file.service);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const rpc = (name: string, args: unknown) =>
    fetch(`${base}/api/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
  return { ...file, base, rpc };
}

describe("dev HTTP adapter", () => {
  it("serves the RPC client's /api/rpc shape from the business file, with no sign-in", async () => {
    const { rpc, path } = await adapter();

    const saved = await rpc("customers.upsertCustomer", {
      fullName: "Maria Example",
      country: "GR",
      clientMutationId: "c1",
    });
    expect(saved.status).toBe(200);
    const listed = await rpc("customers.listCustomers", {});
    expect(await listed.json()).toEqual([expect.objectContaining({ fullName: "Maria Example" })]);

    const db = await inspect(path);
    expect(db.all("SELECT change_source, actor_user_id FROM activity_log")).toEqual([
      { change_source: "desktop", actor_user_id: null },
    ]);
  });

  it("answers an RPC that is not on the business file yet with its error, not a sign-in", async () => {
    const { rpc } = await adapter();

    const response = await rpc("locations.listLocations", {});

    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ code: "RPC_NOT_AVAILABLE" });
  });

  it("refuses anything but POST /api/rpc/<name>", async () => {
    const { base } = await adapter();

    for (const [method, path] of [
      ["GET", "/api/rpc/customers.listCustomers"],
      ["POST", "/api/auth/sign-in/email"],
      ["GET", "/api/organization/current"],
      // The removed in-app assistant: chat, confirm, attachments and ingest apply.
      ["POST", "/api/bro/chat"],
      ["POST", "/api/bro/confirm"],
      ["POST", "/api/bro/upload"],
      ["POST", "/api/bro/ingest/job-1/apply"],
      ["POST", "/api/billing/webhook"],
      // The online lookups are gone: business registry, address and avatar source.
      ["GET", "/api/business-registry/lookup/094014201"],
      ["GET", "/api/gemi-lookup/094014201"],
      ["GET", "/api/address/autocomplete?input=Ermou"],
      ["GET", "/api/address/place?placeId=abc"],
      ["GET", "/api/media/avatar-source?url=https%3A%2F%2Fexample.com%2Fa.png"],
    ]) {
      const response = await fetch(`${base}${path}`, { method });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });
});
