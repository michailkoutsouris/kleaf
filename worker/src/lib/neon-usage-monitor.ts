import * as Sentry from "@sentry/cloudflare";

import type { Env } from "../types";

const NEON_API_BASE = "https://console.neon.tech/api/v2";
const ALERT_THRESHOLDS = [70, 85, 95] as const;

type NeonProjectUsage = {
  compute_time_seconds?: number;
  consumption_period_start?: string;
  consumption_period_end?: string;
};

type UsageAlertState = {
  highestThreshold: number;
  updatedAt: string;
};

export type NeonUsageMonitorResult =
  | { status: "disabled" }
  | { status: "ok"; percentUsed: number; notifiedThresholds: number[] };

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function stateKey(projectId: string, periodStart: string): string {
  const period = periodStart.slice(0, 10) || "current";
  return `.system/neon-usage-alerts/${projectId}/${period}.json`;
}

async function readState(bucket: R2Bucket, key: string): Promise<UsageAlertState> {
  const object = await bucket.get(key);
  if (!object) return { highestThreshold: 0, updatedAt: "" };
  try {
    const value = await object.json<Partial<UsageAlertState>>();
    return {
      highestThreshold: Number(value.highestThreshold) || 0,
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
    };
  } catch {
    return { highestThreshold: 0, updatedAt: "" };
  }
}

async function writeState(
  bucket: R2Bucket,
  key: string,
  highestThreshold: number,
): Promise<void> {
  await bucket.put(
    key,
    JSON.stringify({
      highestThreshold,
      updatedAt: new Date().toISOString(),
    } satisfies UsageAlertState),
    {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { system: "neon-usage-alert" },
    },
  );
}

function reportThreshold(args: {
  threshold: number;
  percentUsed: number;
  computeHours: number;
  limitHours: number;
  periodEnd?: string;
}): void {
  Sentry.withScope((scope) => {
    scope.setLevel("error");
    scope.setFingerprint([
      "neon",
      "compute-usage-threshold",
      String(args.threshold),
    ]);
    scope.setTag("database.provider", "neon");
    scope.setTag("database.usage_threshold", String(args.threshold));
    scope.setContext("database_usage", {
      percentUsed: Math.round(args.percentUsed * 10) / 10,
      computeHours: Math.round(args.computeHours * 100) / 100,
      limitHours: args.limitHours,
      periodEnd: args.periodEnd,
    });
    Sentry.captureMessage(
      `Neon compute usage crossed ${args.threshold}% of the monthly limit`,
      "error",
    );
  });
}

/**
 * Read usage from Neon's control plane without waking Postgres. R2 stores the
 * highest threshold reported in this billing period so the hourly cron emits
 * each 70/85/95 alert exactly once.
 */
export async function monitorNeonComputeUsage(
  env: Env,
  fetcher: typeof fetch = fetch,
): Promise<NeonUsageMonitorResult> {
  const projectId = env.NEON_PROJECT_ID?.trim();
  const apiKey = env.NEON_API_KEY?.trim();
  if (!projectId || !apiKey) return { status: "disabled" };

  const response = await fetcher(
    `${NEON_API_BASE}/projects/${encodeURIComponent(projectId)}`,
    {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Neon usage API failed (${response.status})`);
  }

  const usage = (await response.json()) as NeonProjectUsage;
  const computeSeconds = Number(usage.compute_time_seconds);
  if (!Number.isFinite(computeSeconds) || computeSeconds < 0) {
    throw new Error("Neon usage API returned invalid compute usage");
  }

  const limitHours = positiveNumber(env.NEON_COMPUTE_HOUR_LIMIT, 100);
  const computeHours = computeSeconds / 3_600;
  const percentUsed = (computeHours / limitHours) * 100;
  const key = stateKey(
    projectId,
    usage.consumption_period_start ?? new Date().toISOString(),
  );
  const previous = await readState(env.FILES, key);
  const notifiedThresholds = ALERT_THRESHOLDS.filter(
    (threshold) =>
      threshold > previous.highestThreshold && percentUsed >= threshold,
  );

  for (const threshold of notifiedThresholds) {
    reportThreshold({
      threshold,
      percentUsed,
      computeHours,
      limitHours,
      periodEnd: usage.consumption_period_end,
    });
  }

  if (notifiedThresholds.length > 0) {
    await writeState(env.FILES, key, notifiedThresholds.at(-1) ?? 0);
  }

  return { status: "ok", percentUsed, notifiedThresholds };
}
