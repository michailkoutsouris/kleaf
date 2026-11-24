import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Pool } from "@neondatabase/serverless";
import type { Db } from "../src/db/client";
import type { Env } from "../src/types";

const effectMocks = vi.hoisted(() => ({
  begin: vi.fn(),
  confirm: vi.fn(),
  markUnknown: vi.fn(),
}));

vi.mock("../src/lib/external-effect", () => ({
  beginExternalEffect: effectMocks.begin,
  confirmExternalEffect: effectMocks.confirm,
  markExternalEffectUnknown: effectMocks.markUnknown,
  externalErrorCode: () => "R2_DELETE_TRANSPORT",
}));

import {
  cleanupR2ObjectAfterCommit,
  queueR2CleanupIntent,
} from "../src/lib/r2-cleanup";

const baseArgs = {
  pool: {} as Pool,
  scopeType: "organization" as const,
  scopeId: "org-1",
  objectKey: "old-object-key",
  clientMutationId: "mutation-1",
  actorUserId: "user-1",
};

beforeEach(() => {
  effectMocks.begin.mockReset();
  effectMocks.confirm.mockReset();
  effectMocks.markUnknown.mockReset();
});

describe("post-commit R2 cleanup", () => {
  it("can enqueue requested cleanup inside the caller's business transaction", async () => {
    let inserted: Record<string, unknown> | undefined;
    const tx = {
      insert: () => ({
        values: (values: Record<string, unknown>) => {
          inserted = values;
          return {
            onConflictDoNothing: () => ({
              returning: async () => [{ id: "intent-queued", ...values }],
            }),
          };
        },
      }),
    } as unknown as Db;

    await expect(
      queueR2CleanupIntent(tx, {
        scopeType: "organization",
        scopeId: "org-1",
        objectKey: "old-object-key",
        clientMutationId: "mutation-1:r2-cleanup",
        actorUserId: "user-1",
      }),
    ).resolves.toMatchObject({ id: "intent-queued", status: "requested" });
    expect(inserted).toMatchObject({
      provider: "cloudflare-r2",
      operation: "r2.deleteSupersededObject",
      providerRequestId: "old-object-key",
      providerIdempotencyKey:
        "r2-delete:organization:org-1:old-object-key",
      status: "requested",
    });
  });

  it("confirms a deletion only after R2 accepts it", async () => {
    const claim = { kind: "execute", intent: { id: "intent-1" }, leaseOwner: "lease-1" };
    effectMocks.begin.mockResolvedValue(claim);
    const deleteObject = vi.fn().mockResolvedValue(undefined);

    await expect(
      cleanupR2ObjectAfterCommit({
        ...baseArgs,
        env: { FILES: { delete: deleteObject } } as unknown as Env,
      }),
    ).resolves.toEqual({ status: "confirmed" });
    expect(effectMocks.begin).toHaveBeenCalledWith(
      expect.objectContaining({ providerRequestId: "old-object-key" }),
    );
    expect(deleteObject).toHaveBeenCalledWith("old-object-key");
    expect(effectMocks.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ claim, providerRequestId: "old-object-key" }),
    );
  });

  it("persists an ambiguous delete for reconciliation instead of claiming success", async () => {
    const claim = { kind: "execute", intent: { id: "intent-1" }, leaseOwner: "lease-1" };
    effectMocks.begin.mockResolvedValue(claim);

    await expect(
      cleanupR2ObjectAfterCommit({
        ...baseArgs,
        env: {
          FILES: { delete: vi.fn().mockRejectedValue(new TypeError("network")) },
        } as unknown as Env,
      }),
    ).resolves.toEqual({ status: "pending_reconciliation" });
    expect(effectMocks.markUnknown).toHaveBeenCalledWith(
      expect.objectContaining({
        claim,
        providerRequestId: "old-object-key",
        errorCode: "R2_DELETE_TRANSPORT",
      }),
    );
    expect(effectMocks.confirm).not.toHaveBeenCalled();
  });

  it("does not delete again when the durable intent is already confirmed", async () => {
    effectMocks.begin.mockResolvedValue({
      kind: "confirmed",
      intent: { id: "intent-1" },
    });
    const deleteObject = vi.fn();

    await expect(
      cleanupR2ObjectAfterCommit({
        ...baseArgs,
        env: { FILES: { delete: deleteObject } } as unknown as Env,
      }),
    ).resolves.toEqual({ status: "confirmed" });
    expect(deleteObject).not.toHaveBeenCalled();
  });
});
