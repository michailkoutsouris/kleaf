import { describe, expect, it } from "vitest";

import { resolveConditionalWrite } from "../src/lib/mutation-races";
import { RpcError } from "../src/lib/rpc-error";

describe("mutation race helpers", () => {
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
        current: { version: 3 },
      });
    }
  });
});
