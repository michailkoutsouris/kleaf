// STA-15: one fallback for a failure that is not an RpcError, so the service
// and both adapters answer with the same code and wording.
import { describe, expect, it, vi } from "vitest";

import { RpcError, toRpcError } from "../src/lib/rpc-error";

describe("toRpcError", () => {
  it("keeps an RpcError as it is", () => {
    const refused = new RpcError({ status: 409, code: "VERSION_CONFLICT", message: "Changed." });
    expect(toRpcError(refused, "[test]")).toBe(refused);
  });

  it("turns anything else into INTERNAL_ERROR with the one user-facing wording, logging the cause", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error("disk on fire");
    const error = toRpcError(cause, "[test] op");
    expect(error.toJSON()).toMatchObject({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." });
    expect(error.cause).toBe(cause);
    expect(log).toHaveBeenCalledWith("[test] op failed:", cause);
  });
});
