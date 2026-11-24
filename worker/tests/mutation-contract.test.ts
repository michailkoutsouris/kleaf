import { describe, expect, it } from "vitest";

import { requireClientMutationId } from "../src/lib/mutation-contract";

describe("business mutation contract", () => {
  it("requires a stable non-empty client mutation id", () => {
    expect(() => requireClientMutationId({})).toThrowError(
      expect.objectContaining({ code: "MUTATION_IDENTITY_REQUIRED" }),
    );
    expect(() => requireClientMutationId({ clientMutationId: "   " })).toThrowError(
      expect.objectContaining({ code: "MUTATION_IDENTITY_REQUIRED" }),
    );
    expect(requireClientMutationId({ clientMutationId: "mutation-1" })).toBe(
      "mutation-1",
    );
  });
});
