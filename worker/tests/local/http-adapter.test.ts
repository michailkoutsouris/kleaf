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

    const response = await rpc("rentalAgreements.listRentalAgreements", {});

    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ code: "RPC_NOT_AVAILABLE" });
  });

  it("serves a stored file's bytes at GET /api/files/<id>, never to be cached", async () => {
    const { rpc, base } = await adapter();
    const customer = await (await rpc("customers.upsertCustomer", { fullName: "File Owner", country: "GR", clientMutationId: "c1" })).json();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const updated = await (
      await rpc("customers.updateCustomerAvatar", {
        id: customer.publicId,
        file: { mimeType: "image/png", data: Buffer.from(bytes).toString("base64") },
        clientMutationId: "c2",
      })
    ).json();

    const response = await fetch(`${base}${updated.avatarUrl}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("refuses anything but POST /api/rpc/<name> and GET /api/files/<id>", async () => {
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
      // Files are uploaded inside the mutation that stores them, never posted on their own.
      ["POST", "/api/files"],
      ["POST", "/api/files/0f6c2a1e-0000-4000-8000-000000000000"],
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
