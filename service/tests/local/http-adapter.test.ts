import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";

import { ARGON2_FLOOR } from "../../src/local/envelope";
import { unlockForDev } from "../../src/local/dev-unlock";
import { createHttpAdapter } from "../../src/local/http-adapter";
import { SAMPLE_PASSPHRASE } from "../../src/local/sample-business";
import { createLocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, PASSPHRASE, SETUP, tempFolder } from "./helpers";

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
    expect(db.all("SELECT change_source FROM activity_log")).toEqual([
      { change_source: "desktop" },
    ]);
  });

  it("answers an RPC the business file does not serve with its error, not a sign-in", async () => {
    const { rpc } = await adapter();

    const response = await rpc("reports.runAnything", {});

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "RPC_NOT_FOUND" });
  });

  it("serves a stored file's bytes at GET /api/files/<id>, never to be cached", async () => {
    const { rpc, base } = await adapter();
    const customer = await (await rpc("customers.upsertCustomer", { fullName: "File Owner", country: "GR", clientMutationId: "c1" })).json();
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const updated = await (
      await rpc("customers.updateCustomerAvatar", {
        id: customer.publicId,
        expectedVersion: customer.version,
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

describe("dev HTTP adapter's limits (SPE-28)", () => {
  /** A raw request, so the Host header can be what a rebinding page sends. */
  const raw = (base: string, headers: Record<string, string>, body = "{}") =>
    new Promise<number>((resolve, reject) => {
      const url = new URL(`${base}/api/rpc/customers.listCustomers`);
      const sent = request({ host: url.hostname, port: url.port, path: url.pathname, method: "POST", headers }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      sent.on("error", reject);
      sent.end(body);
    });

  it("answers only requests a web page elsewhere can't forge: JSON bodies, to a loopback host name", async () => {
    const { base } = await adapter();
    const port = new URL(base).port;

    expect(await raw(base, { "Content-Type": "application/json" })).toBe(200);
    expect(await raw(base, { "Content-Type": "application/json", Host: `localhost:${port}` })).toBe(200);
    // A cross-site form or fetch without a preflight can only send text/plain or form bodies.
    expect(await raw(base, { "Content-Type": "text/plain" })).toBe(415);
    // A DNS-rebinding page reaches the port under its own host name.
    expect(await raw(base, { "Content-Type": "application/json", Host: `attacker.example:${port}` })).toBe(403);
  });

  it("serves only a business file whose passphrase is public: the development or the sample one", async () => {
    const own = async (passphrase: string) => {
      const path = join(await tempFolder(), "Own.kleaf");
      const maker = createLocalService({ argon2: ARGON2_FLOOR });
      await maker.create(path, passphrase, SETUP);
      await maker.lock();
      const service = createLocalService({ argon2: ARGON2_FLOOR });
      onTestFinished(() => service.lock());
      await service.open(path);
      return service;
    };

    const dev = await own("development only");
    await unlockForDev(dev);
    expect(dev.status().locked).toBe(false);
    const sample = await own(SAMPLE_PASSPHRASE);
    await unlockForDev(sample);
    expect(sample.status().locked).toBe(false);

    // A business file with its own passphrase holds real records: it stays locked.
    const real = await own(PASSPHRASE);
    await expect(unlockForDev(real)).rejects.toThrow(/desktop app/);
    expect(real.status().locked).toBe(true);
  });
});
