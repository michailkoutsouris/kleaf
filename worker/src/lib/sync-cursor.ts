export type SyncScopeType = "organization" | "user";

export function parseSyncCursor(value: string | undefined): bigint | null {
  const normalized = value?.trim() || "0";
  if (!/^\d+$/.test(normalized)) return null;
  return BigInt(normalized);
}

export function syncHubName(scopeType: SyncScopeType, scopeId: string): string {
  return `${scopeType === "organization" ? "org" : "user"}:${scopeId}`;
}

export function shouldAdvanceSyncCursor(
  current: string,
  incoming: string,
): boolean {
  const currentCursor = parseSyncCursor(current);
  const incomingCursor = parseSyncCursor(incoming);
  return (
    currentCursor !== null &&
    incomingCursor !== null &&
    incomingCursor > currentCursor
  );
}

export function resolveCatchUpWindow(args: {
  after: bigint;
  minimumReplayCursor: bigint;
  maximum: bigint;
  returnedCursors: string[];
  hasMore: boolean;
}): { highWaterCursor: string; resetRequired: boolean } {
  const resetRequired =
    (args.after > 0n && args.after > args.maximum) ||
    (args.after > 0n &&
      args.minimumReplayCursor > 0n &&
      args.after < args.minimumReplayCursor);
  const lastReturned = args.returnedCursors.at(-1);
  return {
    highWaterCursor:
      resetRequired
        ? args.maximum.toString()
        : (lastReturned ?? args.after.toString()),
    resetRequired,
  };
}
