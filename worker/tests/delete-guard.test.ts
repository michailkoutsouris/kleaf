import { describe, expect, it, vi } from "vitest";

import type { Db } from "../src/db/client";
import {
  analyzeDeleteInTransaction,
  guardDeleteInTransaction,
} from "../src/lib/deleteGuard";

function txWithResults(results: unknown[][]) {
  const execute = vi.fn(async () => results.shift() ?? []);
  return { tx: { execute } as unknown as Db, execute };
}

describe("transaction-scoped delete guards", () => {
  it("reports org-scoped cascade blockers without writing", async () => {
    const { tx, execute } = txWithResults([[{ public_id: "ITM-1" }]]);

    const analysis = await analyzeDeleteInTransaction(
      tx,
      "org-1",
      "inventory_category",
      "CAT-1",
    );

    expect(analysis.canDelete).toBe(false);
    expect(analysis.canCascade).toBe(true);
    expect(analysis.cascadeable).toEqual([
      expect.objectContaining({ key: "items", count: 1 }),
    ]);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("analyzes and cascades dependents on the caller transaction", async () => {
    const { tx, execute } = txWithResults([
      [{ public_id: "ITM-1" }],
      [],
    ]);

    await expect(guardDeleteInTransaction(
      tx,
      "org-1",
      "inventory_category",
      "CAT-1",
      true,
      { userId: "user-1" },
      123,
    )).resolves.toEqual(expect.objectContaining({ canCascade: true }));

    expect(execute).toHaveBeenCalledTimes(2);
  });

  it("rejects manual blockers before any cascade write", async () => {
    const { tx, execute } = txWithResults([
      [{ public_id: "IMPACT-1" }],
      [],
      [],
      [],
      [],
      [],
    ]);

    await expect(guardDeleteInTransaction(
      tx,
      "org-1",
      "inventory_item",
      "ITM-1",
      true,
      { userId: "user-1" },
    )).rejects.toMatchObject({ status: 409 });

    expect(execute).toHaveBeenCalledTimes(6);
  });
});
