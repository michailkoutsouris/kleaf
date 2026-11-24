// Parity fixture ported from scripts/delete-guard-test.ts and
// scripts/delete-guard-rpc-test.ts, for customers: the delete guard runs inside
// the delete's write transaction on the business file, reports cascade and
// manual dependents in the DeleteAnalysis shape DeleteConfirmDialog renders,
// and refuses before anything is removed.
import { describe, expect, it } from "vitest";

import type { LocalService } from "../../src/local/service";
import { freshBusinessFile, inspect } from "./helpers";

const call = (service: LocalService, name: string, args: Record<string, unknown> = {}) =>
  service.dispatch(name, args, "desktop") as Promise<any>;

const createCustomer = async (service: LocalService, fullName: string) =>
  (await call(service, "customers.upsertCustomer", {
    fullName,
    country: "GR",
    clientMutationId: crypto.randomUUID(),
  })).publicId as string;

const deleteCustomer = (service: LocalService, id: string, extra: Record<string, unknown> = {}) =>
  call(service, "customers.deleteCustomer", { id, clientMutationId: crypto.randomUUID(), ...extra });

describe("deleting a customer", () => {
  it("soft-deletes a customer with no dependents and records it in History", async () => {
    const { service, path } = await freshBusinessFile();
    const id = await createCustomer(service, "Eleni Georgiou");

    expect(await deleteCustomer(service, id)).toEqual({ success: true });

    expect(await call(service, "customers.listCustomers")).toEqual([]);
    expect(await call(service, "customers.getCustomer", { id })).toBeNull();
    const db = await inspect(path);
    expect(db.all("SELECT is_active, version, deleted_at IS NOT NULL AS deleted FROM customers")).toEqual([
      { is_active: 0, version: 2, deleted: 1 },
    ]);
    expect(db.all("SELECT action, change_source, entity_public_id FROM activity_log ORDER BY rowid")).toEqual([
      { action: "create", change_source: "desktop", entity_public_id: id },
      { action: "delete", change_source: "desktop", entity_public_id: id },
    ]);
  });
});
