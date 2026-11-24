import { beforeEach, describe, expect, it, vi } from "vitest";

const sentry = vi.hoisted(() => ({
  captureMessage: vi.fn(),
  setContext: vi.fn(),
  setFingerprint: vi.fn(),
  setLevel: vi.fn(),
  setTag: vi.fn(),
}));

vi.mock("@sentry/cloudflare", () => ({
  captureMessage: sentry.captureMessage,
  withScope: (callback: (scope: typeof sentry) => void) => callback(sentry),
}));

import type { Env } from "../src/types";
import { monitorNeonComputeUsage } from "../src/lib/neon-usage-monitor";

function createBucket() {
  const values = new Map<string, unknown>();
  return {
    values,
    bucket: {
      get: vi.fn(async (key: string) => {
        if (!values.has(key)) return null;
        return { json: async () => values.get(key) };
      }),
      put: vi.fn(async (key: string, value: string) => {
        values.set(key, JSON.parse(value));
        return {};
      }),
    } as unknown as R2Bucket,
  };
}

describe("Neon compute usage monitoring", () => {
  beforeEach(() => {
    for (const mock of Object.values(sentry)) mock.mockReset();
  });

  it("emits each crossed threshold once per billing period", async () => {
    const { bucket } = createBucket();
    const env = {
      FILES: bucket,
      NEON_API_KEY: "project-key",
      NEON_PROJECT_ID: "project-1",
      NEON_COMPUTE_HOUR_LIMIT: "100",
    } as Env;
    const fetcher = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          compute_time_seconds: 96 * 3_600,
          consumption_period_start: "2026-07-01T00:00:00Z",
          consumption_period_end: "2026-08-01T00:00:00Z",
        }),
        { status: 200 },
      ),
    ) as typeof fetch;

    const first = await monitorNeonComputeUsage(env, fetcher);
    const second = await monitorNeonComputeUsage(env, fetcher);

    expect(first).toMatchObject({
      status: "ok",
      percentUsed: 96,
      notifiedThresholds: [70, 85, 95],
    });
    expect(second).toMatchObject({ notifiedThresholds: [] });
    expect(sentry.captureMessage).toHaveBeenCalledTimes(3);
    expect(sentry.setFingerprint).toHaveBeenCalledWith([
      "neon",
      "compute-usage-threshold",
      "95",
    ]);
  });

  it("does nothing without the project-scoped API key", async () => {
    const fetcher = vi.fn() as typeof fetch;
    const result = await monitorNeonComputeUsage(
      { FILES: createBucket().bucket } as Env,
      fetcher,
    );

    expect(result).toEqual({ status: "disabled" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
