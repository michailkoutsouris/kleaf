import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Auth } from "../src/auth";
import { RpcError } from "../src/lib/rpc-error";
import { reportAuthSessionResolutionFailure } from "../src/lib/runtime-observability";
import { resolveAuthSession } from "../src/session";

vi.mock("../src/lib/runtime-observability", () => ({
  reportAuthSessionResolutionFailure: vi.fn(),
  reportDatabaseCapacityExhausted: vi.fn(),
}));

const reportFailure = vi.mocked(reportAuthSessionResolutionFailure);
const getSession = vi.fn<Auth["api"]["getSession"]>();
const auth = { api: { getSession } } as Auth;

describe("session resolution availability contract", () => {
  beforeEach(() => {
    getSession.mockReset();
    reportFailure.mockReset();
  });

  it("keeps a missing or expired session distinct from infrastructure failure", async () => {
    getSession.mockResolvedValueOnce(null);

    await expect(resolveAuthSession(auth, new Headers())).resolves.toBeNull();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it("maps Better Auth failures to a retryable 503 and records the cause", async () => {
    const cause = new Error("database connection failed");
    getSession.mockRejectedValueOnce(cause);

    const error = await resolveAuthSession(auth, new Headers()).catch(
      (caught) => caught,
    );
    expect(error).toBeInstanceOf(RpcError);
    expect(error).toMatchObject({
      status: 503,
      code: "AUTH_SESSION_UNAVAILABLE",
      retryable: true,
    });
    expect(error.cause).toBe(cause);
    expect(reportFailure).toHaveBeenCalledOnce();
    expect(reportFailure).toHaveBeenCalledWith(cause);
  });

  it("maps Neon quota exhaustion to the non-retryable capacity contract", async () => {
    const cause = new Error(
      "Server error (HTTP status 402): exceeded the compute time quota",
    );
    getSession.mockRejectedValueOnce(cause);

    await expect(resolveAuthSession(auth, new Headers())).rejects.toMatchObject({
      status: 503,
      code: "DATABASE_CAPACITY_EXHAUSTED",
      retryable: false,
      cause,
    });
    expect(reportFailure).not.toHaveBeenCalled();
  });
});
