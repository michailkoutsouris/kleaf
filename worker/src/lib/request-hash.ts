const textEncoder = new TextEncoder();

function canonicalize(value: unknown, seen: Set<object>): unknown {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new TypeError("Mutation requests cannot contain non-finite numbers");
    }
    return Object.is(value, -0) ? 0 : value;
  }

  if (
    typeof value === "undefined" ||
    typeof value === "bigint" ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    throw new TypeError(`Mutation requests cannot contain ${typeof value} values`);
  }

  if (typeof value !== "object") return value;
  if (seen.has(value)) {
    throw new TypeError("Mutation requests cannot contain circular references");
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => canonicalize(item, seen));
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError("Mutation requests must contain only JSON objects");
    }

    const source = value as Record<string, unknown>;
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      result[key] = canonicalize(source[key], seen);
    }
    return result;
  } finally {
    seen.delete(value);
  }
}

export function canonicalRequestJson(value: unknown): string {
  return JSON.stringify(canonicalize(value, new Set()));
}

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function canonicalRequestHash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    textEncoder.encode(canonicalRequestJson(value)),
  );
  return toHex(new Uint8Array(digest));
}
