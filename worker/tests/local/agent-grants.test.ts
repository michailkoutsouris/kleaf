// Seam 1: agent grants on the business file (spec stories 126, 129, 133, 134,
// 137). A grant is created in the app and shown once; the business file keeps
// only a hash of its token, so revoking it or opening another business file
// cuts the agent off. Calls made under a grant carry its change source.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect, PASSPHRASE } from "./helpers";

type Grant = { id: string; agentName: string; clientLabel: string | null; createdAt: string; token?: string };

const createGrant = (service: LocalService, agentName: string, clientMutationId: string = crypto.randomUUID()) =>
  service.dispatch("agentGrants.createGrant", { agentName, clientMutationId }, "desktop") as Promise<Grant>;
const revokeGrant = (service: LocalService, id: string) =>
  service.dispatch("agentGrants.revokeGrant", { id, clientMutationId: crypto.randomUUID() }, "desktop");
const listGrants = (service: LocalService) => service.dispatch("agentGrants.listGrants", {}, "desktop") as Promise<Grant[]>;

describe("agent grants", () => {
  it("show the token once and keep only its hash in the business file", async () => {
    const { service, path } = await freshBusinessFile();
    const cmid = crypto.randomUUID();

    const grant = await createGrant(service, "Claude Desktop", cmid);

    expect(grant).toMatchObject({ id: expect.stringMatching(/^AGT-[A-Z0-9]{8}$/), agentName: "Claude Desktop" });
    expect(grant.token).toMatch(/^lmk_[A-Za-z0-9_-]{43}$/);
    // A repeated client mutation id returns the grant, never its token again.
    const replay = await createGrant(service, "Claude Desktop", cmid);
    expect(replay).toEqual({ ...grant, token: undefined });
    expect((await listGrants(service)).map(({ id, agentName, clientLabel }) => ({ id, agentName, clientLabel }))).toEqual([
      { id: grant.id, agentName: "Claude Desktop", clientLabel: null },
    ]);

    await service.lock();
    const token = grant.token!;
    const files = await readdir(path);
    for (const name of files) expect((await readFile(join(path, name))).includes(token)).toBe(false);
    await service.unlock({ passphrase: PASSPHRASE });
    const db = await inspect(path);
    const dump = JSON.stringify([
      db.all("SELECT * FROM agent_grants"),
      db.all("SELECT * FROM mutation_receipts"),
      db.all("SELECT * FROM activity_log"),
    ]);
    expect(dump).not.toContain(token);
    expect(db.all("SELECT token_hash FROM agent_grants")).toEqual([
      { token_hash: expect.stringMatching(/^[0-9a-f]{64}$/) },
    ]);
  });

  it("let an agent in under its own name until the grant is revoked", async () => {
    const { service } = await freshBusinessFile();
    const claude = await createGrant(service, "Claude Desktop");
    const cursor = await createGrant(service, "Cursor");

    expect(await service.authorizeAgent(claude.token!)).toEqual({ grantId: claude.id, changeSource: "mcp:Claude Desktop" });
    expect(await service.authorizeAgent(cursor.token!)).toEqual({ grantId: cursor.id, changeSource: "mcp:Cursor" });

    await revokeGrant(service, claude.id);

    await expect(service.authorizeAgent(claude.token!)).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED", status: 403 });
    expect(await service.authorizeAgent(cursor.token!)).toMatchObject({ changeSource: "mcp:Cursor" });
    expect((await listGrants(service)).map((g) => g.agentName)).toEqual(["Cursor"]);
  });

  it("refuse a missing or unknown token, and every token while locked", async () => {
    const { service, recoveryKey } = await freshBusinessFile();
    const grant = await createGrant(service, "Claude Desktop");

    await expect(service.authorizeAgent("")).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });
    await expect(service.authorizeAgent(`lmk_${"A".repeat(43)}`)).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });

    await service.lock();
    await expect(service.authorizeAgent(grant.token!)).rejects.toMatchObject({ code: "LOCKED", status: 423 });
    await service.unlock({ recoveryKey });
    expect(await service.authorizeAgent(grant.token!)).toMatchObject({ grantId: grant.id });
  });

  it("never cross business files: opening another one refuses the first one's tokens", async () => {
    const { service, path } = await freshBusinessFile();
    const grant = await createGrant(service, "Claude Desktop");

    await service.create(join(path, "..", "Second business.korvin"), PASSPHRASE);
    await expect(service.authorizeAgent(grant.token!)).rejects.toMatchObject({ code: "AGENT_GRANT_REFUSED" });

    await service.open(path);
    await service.unlock({ passphrase: PASSPHRASE });
    expect(await service.authorizeAgent(grant.token!)).toMatchObject({ grantId: grant.id });
  });

  it("show the client an agent reports only as a label, never as its identity", async () => {
    const { service } = await freshBusinessFile();
    const grant = await createGrant(service, "Claude Desktop");

    expect(await service.authorizeAgent(grant.token!, "claude-ai 0.14.1")).toMatchObject({ grantId: grant.id });
    expect((await listGrants(service))[0]).toMatchObject({ agentName: "Claude Desktop", clientLabel: "claude-ai 0.14.1" });
    // Another grant's name as the client label changes nothing about whose call it is.
    expect(await service.authorizeAgent(grant.token!, "Cursor")).toEqual({ grantId: grant.id, changeSource: "mcp:Claude Desktop" });
  });

  it("put the agent's name in History, where its change can be undone", async () => {
    const { service } = await freshBusinessFile();
    const grant = await createGrant(service, "Claude Desktop");
    const { changeSource } = await service.authorizeAgent(grant.token!);

    const saved = (await service.dispatch(
      "customers.upsertCustomer",
      { fullName: "Agent Made Co", country: "GR", clientMutationId: crypto.randomUUID() },
      changeSource,
    )) as { publicId: string };
    const {
      entries: [entry],
    } = (await service.dispatch("activity.list", {}, "desktop")) as { entries: Array<{ id: string; changeSource: string }> };
    expect(entry).toMatchObject({ changeSource: "mcp:Claude Desktop" });

    expect(
      await service.dispatch("activity.reverse", { id: entry.id, clientMutationId: crypto.randomUUID() }, "desktop"),
    ).toEqual({ reversed: true });
    const customers = (await service.dispatch("customers.listCustomers", {}, "desktop")) as Array<{ publicId: string }>;
    expect(customers.map((c) => c.publicId)).not.toContain(saved.publicId);
  });
});
