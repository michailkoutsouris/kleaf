import { describe, expect, it } from "vitest";

import type { Db } from "../src/db/client";
import {
  claimExternalIntent,
  enqueueExternalIntent,
  releaseExternalIntent,
} from "../src/lib/external-intents";
import { RpcError } from "../src/lib/rpc-error";

function enqueueDb(args: {
  inserted?: Record<string, unknown>;
  existing?: Record<string, unknown>;
}) {
  return {
    insert: () => ({
      values: () => ({
        onConflictDoNothing: () => ({
          returning: async () => args.inserted ? [args.inserted] : [],
        }),
      }),
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => args.existing ? [args.existing] : [],
        }),
      }),
    }),
  } as unknown as Db;
}

describe("external intent outbox", () => {
  const request = {
    scopeType: "organization" as const,
    scopeId: "org-1",
    operation: "invoice.transmit",
    provider: "mydata",
    idempotencyKey: "invoice:INV-1:v2",
    requestHash: "request-hash",
    providerIdempotencyKey: "korvin:invoice:INV-1:v2",
  };

  it("enqueues coordination metadata without an effect payload", async () => {
    const intent = await enqueueExternalIntent(
      enqueueDb({ inserted: { id: "intent-1", status: "requested" } }),
      request,
    );
    expect(intent).toEqual({ id: "intent-1", status: "requested" });
  });

  it("deduplicates the same stable provider request", async () => {
    const existing = {
      id: "intent-1",
      status: "confirmed",
      requestHash: request.requestHash,
      providerIdempotencyKey: request.providerIdempotencyKey,
    };
    const intent = await enqueueExternalIntent(
      enqueueDb({ existing }),
      request,
    );
    expect(intent).toEqual(existing);
  });

  it("rejects an external intent key reused for different arguments", async () => {
    try {
      await enqueueExternalIntent(
        enqueueDb({
          existing: {
            id: "intent-1",
            status: "confirmed",
            requestHash: "other-hash",
            providerIdempotencyKey: request.providerIdempotencyKey,
          },
        }),
        request,
      );
      throw new Error("expected idempotency error");
    } catch (error) {
      expect(error).toBeInstanceOf(RpcError);
      expect((error as RpcError).code).toBe("IDEMPOTENCY_KEY_REUSED");
    }
  });

  it("never treats an unknown outcome as a resendable delivery", async () => {
    const db = {
      update: () => ({
        set: () => ({
          where: () => ({ returning: async () => [] }),
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [{
              id: "intent-1",
              status: "unknown_reconcile",
              version: 4,
              leaseExpiresAt: null,
            }],
          }),
        }),
      }),
    } as unknown as Db;

    await expect(
      claimExternalIntent(db, {
        id: "intent-1",
        leaseOwner: "worker-1",
      }),
    ).rejects.toMatchObject({
      code: "EXTERNAL_INTENT_NOT_CLAIMABLE",
      retryable: false,
    });
  });

  it("releases only a claimed inbound delivery for a safe local retry", async () => {
    let written: Record<string, unknown> | undefined;
    const db = {
      update: () => ({
        set: (value: Record<string, unknown>) => {
          written = value;
          return {
            where: () => ({
              returning: async () => [{ id: "intent-1", status: "requested" }],
            }),
          };
        },
      }),
    } as unknown as Db;

    await expect(
      releaseExternalIntent(db, {
        id: "intent-1",
        leaseOwner: "webhook-worker-1",
        lastErrorCode: "LOCAL_TRANSACTION_FAILED",
      }),
    ).resolves.toMatchObject({ status: "requested" });
    expect(written).toMatchObject({
      status: "requested",
      lastErrorCode: "LOCAL_TRANSACTION_FAILED",
      leaseOwner: null,
      leaseExpiresAt: null,
    });
  });
});
