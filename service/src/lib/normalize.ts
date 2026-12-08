// Light value normalizers used by the RPC handlers.

export function toOptionalString(value: unknown): string | undefined {
  const next = typeof value === "string" ? value.trim() : "";
  return next ? next : undefined;
}

export function toOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}
