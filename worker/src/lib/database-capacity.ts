import { RpcError } from "./rpc-error";

export const DATABASE_CAPACITY_EXHAUSTED_CODE =
  "DATABASE_CAPACITY_EXHAUSTED";
export const DATABASE_CAPACITY_EXHAUSTED_MESSAGE =
  "The service is temporarily unavailable because database capacity has been reached. Please try again later.";
export const DATABASE_CAPACITY_RETRY_AFTER_SECONDS = 5 * 60;

const CIRCUIT_OPEN_MS = DATABASE_CAPACITY_RETRY_AFTER_SECONDS * 1_000;
let circuitOpenUntil = 0;

function errorMessages(error: unknown): string[] {
  const messages: string[] = [];
  const seen = new Set<unknown>();
  let current = error;

  for (let depth = 0; depth < 5 && current && !seen.has(current); depth += 1) {
    seen.add(current);
    if (current instanceof Error) {
      messages.push(current.name, current.message);
      current = current.cause;
      continue;
    }
    if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (typeof record.message === "string") messages.push(record.message);
      current = record.cause;
      continue;
    }
    if (typeof current === "string") messages.push(current);
    break;
  }

  return messages;
}

/** Match only Neon's compute-quota response, never application-level HTTP 402s. */
export function isNeonComputeQuotaError(error: unknown): boolean {
  const text = errorMessages(error).join(" ").toLowerCase();
  return (
    text.includes("compute time quota") ||
    (text.includes("neon") &&
      text.includes("http status 402") &&
      text.includes("exceeded") &&
      text.includes("quota"))
  );
}

export function createDatabaseCapacityError(cause?: unknown): RpcError {
  return new RpcError({
    status: 503,
    code: DATABASE_CAPACITY_EXHAUSTED_CODE,
    message: DATABASE_CAPACITY_EXHAUSTED_MESSAGE,
    retryable: false,
    details: {
      service: "database",
      recovery: "operator_action_required",
    },
    cause,
  });
}

export function openDatabaseCapacityCircuit(now = Date.now()): void {
  circuitOpenUntil = Math.max(circuitOpenUntil, now + CIRCUIT_OPEN_MS);
}

export function clearDatabaseCapacityCircuit(): void {
  circuitOpenUntil = 0;
}

export function isDatabaseCapacityCircuitOpen(now = Date.now()): boolean {
  return circuitOpenUntil > now;
}

export function resetDatabaseCapacityStateForTests(): void {
  circuitOpenUntil = 0;
}
