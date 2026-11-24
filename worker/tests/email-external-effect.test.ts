import { afterEach, describe, expect, it, vi } from "vitest";

import { ResendRejectedError, sendMail } from "../src/lib/email";
import {
  externalErrorCode,
  externalOutcomeUnknown,
  type ExternalEffectClaim,
} from "../src/lib/external-effect";
import { RpcError } from "../src/lib/rpc-error";
import type { Env } from "../src/types";

const env = {
  RESEND_API_KEY: "test-key",
  RESEND_FROM_EMAIL: "noreply@example.com",
} as Env;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("external email delivery", () => {
  it("passes the stable provider idempotency key and returns the provider id", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(
        "korvin-accountant-mutation-1",
      );
      return Response.json({ id: "resend-message-1" });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      sendMail(env, {
        to: "accountant@example.com",
        subject: "Export",
        html: "<p>Export</p>",
        idempotencyKey: "korvin-accountant-mutation-1",
      }),
    ).resolves.toEqual({ skipped: false, id: "resend-message-1" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("classifies an HTTP provider rejection separately from an ambiguous transport failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("rejected", { status: 422 })));
    await expect(
      sendMail(env, {
        to: "accountant@example.com",
        subject: "Export",
        html: "<p>Export</p>",
      }),
    ).rejects.toBeInstanceOf(ResendRejectedError);

    expect(externalErrorCode(new TypeError("network"), "RESEND")).toBe(
      "RESEND_TRANSPORT",
    );
  });

  it("returns a non-retryable reconciliation error for an ambiguous outcome", () => {
    const claim = {
      kind: "execute",
      leaseOwner: "lease-1",
      intent: { id: "intent-1", operation: "accountant.emailExport" },
    } as ExternalEffectClaim;
    const error = externalOutcomeUnknown(
      claim as Extract<ExternalEffectClaim, { kind: "execute" }>,
      new TypeError("connection reset"),
    );

    expect(error).toBeInstanceOf(RpcError);
    expect(error).toMatchObject({
      status: 503,
      code: "EXTERNAL_OUTCOME_UNKNOWN",
      retryable: false,
      details: {
        intentId: "intent-1",
        operation: "accountant.emailExport",
      },
    });
  });
});
