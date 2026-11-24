function errorName(error: unknown): string {
  return error instanceof Error && error.name ? error.name : "UnknownError";
}

const DATABASE_CAPACITY_REPORT_COOLDOWN_MS = 5 * 60_000;
let lastDatabaseCapacityReportAt = 0;

export function reportDatabaseCapacityExhausted(args: {
  error: unknown;
  stage: string;
  requestId?: string | null;
}): boolean {
  const now = Date.now();
  if (now - lastDatabaseCapacityReportAt < DATABASE_CAPACITY_REPORT_COOLDOWN_MS) {
    return false;
  }
  lastDatabaseCapacityReportAt = now;
  const context = {
    provider: "neon",
    failure: "compute_quota_exhausted",
    stage: args.stage,
    requestId: args.requestId || undefined,
    errorName: errorName(args.error),
  };
  console.error(JSON.stringify({
    event: "database_capacity_exhausted",
    ...context,
  }));
  return true;
}

export function resetRuntimeObservabilityStateForTests(): void {
  lastDatabaseCapacityReportAt = 0;
}
