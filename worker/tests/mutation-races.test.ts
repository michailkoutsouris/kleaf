import { describe, expect, it } from "vitest";

import {
  requireExpectedVersion,
  resolveConditionalWrite,
  sortMutationLocks,
  withSerializableRetry,
} from "../src/lib/mutation-races";
import { RpcError } from "../src/lib/rpc-error";

describe("mutation race helpers", () => {
  it("sorts locks by table and public id", () => {
    expect(
      sortMutationLocks([
        { table: "stock", publicId: "ITM-2" },
        { table: "appointments", publicId: "APT-1" },
        { table: "stock", publicId: "ITM-1" },
      ]),
    ).toEqual([
      { table: "appointments", publicId: "APT-1" },
      { table: "stock", publicId: "ITM-1" },
      { table: "stock", publicId: "ITM-2" },
    ]);
  });

  it("requires and validates optimistic-concurrency preconditions", () => {
    expect(requireExpectedVersion(3)).toBe(3);
    expect(requireExpectedVersion(undefined, { required: false })).toBeUndefined();

    for (const version of [undefined, null]) {
      try {
        requireExpectedVersion(version);
        throw new Error("expected precondition error");
      } catch (error) {
        expect(error).toBeInstanceOf(RpcError);
        expect((error as RpcError).status).toBe(428);
        expect((error as RpcError).code).toBe("PRECONDITION_REQUIRED");
      }
    }
  });

  it("returns a structured conflict after a failed conditional update", async () => {
    try {
      await resolveConditionalWrite({
        updated: [],
        expectedVersion: 2,
        loadCurrent: async () => ({ version: 3, deletedAt: null, secret: "omit" }),
        safeCurrent: (record) => ({ version: record.version }),
      });
      throw new Error("expected version conflict");
    } catch (error) {
      expect(error).toBeInstanceOf(RpcError);
      expect((error as RpcError).code).toBe("VERSION_CONFLICT");
      expect((error as RpcError).details).toEqual({
        expectedVersion: 2,
        currentVersion: 3,
        tombstone: false,
        current: { version: 3 },
      });
    }
  });

  it("retries serialization failures at most three times", async () => {
    const attempts: number[] = [];
    const waits: number[] = [];
    const result = await withSerializableRetry({
      run: async (attempt) => {
        attempts.push(attempt);
        if (attempt < 3) throw { code: "40001" };
        return "committed";
      },
      jitterMs: (attempt) => attempt,
      wait: async (milliseconds) => {
        waits.push(milliseconds);
      },
    });

    expect(result).toBe("committed");
    expect(attempts).toEqual([1, 2, 3]);
    expect(waits).toEqual([1, 2]);
  });

  it("does not retry ordinary failures", async () => {
    let attempts = 0;
    await expect(
      withSerializableRetry({
        run: async () => {
          attempts += 1;
          throw new Error("validation failed");
        },
        wait: async () => undefined,
      }),
    ).rejects.toThrow("validation failed");
    expect(attempts).toBe(1);
  });
});
