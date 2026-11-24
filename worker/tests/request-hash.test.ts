import { describe, expect, it } from "vitest";

import {
  canonicalRequestHash,
  canonicalRequestJson,
} from "../src/lib/request-hash";

describe("canonical mutation request hashing", () => {
  it("is stable across object key order", async () => {
    const left = {
      expectedVersion: 4,
      record: { name: "Korvin", enabled: true },
    };
    const right = {
      record: { enabled: true, name: "Korvin" },
      expectedVersion: 4,
    };

    expect(canonicalRequestJson(left)).toBe(canonicalRequestJson(right));
    expect(await canonicalRequestHash(left)).toBe(
      await canonicalRequestHash(right),
    );
  });

  it("distinguishes meaningful argument changes", async () => {
    const first = await canonicalRequestHash({ publicId: "CUS-1", version: 1 });
    const second = await canonicalRequestHash({ publicId: "CUS-1", version: 2 });

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects values that cannot be represented deterministically", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() => canonicalRequestJson(circular)).toThrow("circular references");
    expect(() => canonicalRequestJson({ value: Number.NaN })).toThrow(
      "non-finite numbers",
    );
  });
});
