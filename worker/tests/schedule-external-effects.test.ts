import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Pool } from "@neondatabase/serverless";
import type { Db } from "../src/db/client";
import type { ReportSchedule } from "../src/db/schema";
import type { Env } from "../src/types";
import { canonicalRequestHash } from "../src/lib/request-hash";

const resendMocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("../src/lib/resend-effect", () => ({
  sendMailWithIntent: resendMocks.send,
}));

import {
  executeSchedule,
  scheduleDeliveryIdentity,
} from "../src/routes/schedules";

const schedule = {
  id: "row-1",
  organizationId: "org-1",
  publicId: "RSC-1",
  kind: "low_stock",
  name: "Low stock",
  recipients: ["first@example.com", "second@example.com"],
} as ReportSchedule;

function scheduleDb() {
  return {
    select: () => ({
      from: () => ({
        where: async () => [{
          itemName: "Oil filter",
          sku: "OF-1",
          currentStock: 1,
          minimumStock: 2,
          unitOfMeasure: "pcs",
          isActive: true,
          trackStock: true,
        }],
      }),
    }),
    update: () => ({
      set: () => ({ where: async () => [] }),
    }),
  } as unknown as Db;
}

beforeEach(() => {
  resendMocks.send.mockReset();
  resendMocks.send.mockImplementation(async (args) => {
    await canonicalRequestHash(args.request);
    return { skipped: false, id: "email-1" };
  });
});

describe("scheduled email external intents", () => {
  it("uses one stable, non-PII delivery identity per run and recipient", async () => {
    const options = {
      pool: {} as Pool,
      runIdentity: "scheduled:2026-07-15",
    };
    const env = { RESEND_API_KEY: "configured" } as Env;

    await expect(
      executeSchedule(env, scheduleDb(), schedule, options),
    ).resolves.toMatchObject({ status: "sent" });
    const firstRunIds = resendMocks.send.mock.calls.map(
      ([args]) => args.clientMutationId as string,
    );

    expect(firstRunIds).toHaveLength(2);
    expect(new Set(firstRunIds).size).toBe(2);
    expect(firstRunIds.every((id) => /^schedule:[a-f0-9]{64}$/.test(id))).toBe(true);
    expect(firstRunIds.join(" ")).not.toContain("@example.com");
    expect(
      resendMocks.send.mock.calls.every(([args]) =>
        !JSON.stringify(args.request).includes("@example.com") &&
        !JSON.stringify(args.request).includes("Oil filter")
      ),
    ).toBe(true);

    resendMocks.send.mockClear();
    await executeSchedule(env, scheduleDb(), schedule, options);
    expect(
      resendMocks.send.mock.calls.map(([args]) => args.clientMutationId),
    ).toEqual(firstRunIds);
  });

  it("changes delivery identities for a new logical run", async () => {
    const env = { RESEND_API_KEY: "configured" } as Env;
    await executeSchedule(env, scheduleDb(), schedule, {
      pool: {} as Pool,
      runIdentity: "manual:mutation-1",
    });
    const first = resendMocks.send.mock.calls[0]?.[0].clientMutationId;
    resendMocks.send.mockClear();

    await executeSchedule(env, scheduleDb(), schedule, {
      pool: {} as Pool,
      runIdentity: "manual:mutation-2",
    });
    expect(resendMocks.send.mock.calls[0]?.[0].clientMutationId).not.toBe(first);
  });

  it("keeps durable intent metadata stable and free of recipient PII", async () => {
    const first = await scheduleDeliveryIdentity({
      schedulePublicId: "SCH-ABCDEFGH",
      runIdentity: "manual:mutation-1",
      recipient: "private@example.com",
    });
    const replay = await scheduleDeliveryIdentity({
      schedulePublicId: "SCH-ABCDEFGH",
      runIdentity: "manual:mutation-1",
      recipient: "private@example.com",
    });

    expect(replay).toEqual(first);
    expect(first.deliveryIdentity).toMatch(/^schedule:[a-f0-9]{64}$/);
    expect(JSON.stringify(first.request)).not.toContain("private@example.com");
    expect(first.requestHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
