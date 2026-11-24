import { describe, expect, it } from "vitest";

import {
  parseSyncCursor,
  resolveCatchUpWindow,
  shouldAdvanceSyncCursor,
  syncHubName,
} from "../src/lib/sync-cursor";

describe("realtime cursor protocol", () => {
  it("ignores duplicated, stale, out-of-order, and malformed hints", () => {
    expect(shouldAdvanceSyncCursor("10", "10")).toBe(false);
    expect(shouldAdvanceSyncCursor("10", "9")).toBe(false);
    expect(shouldAdvanceSyncCursor("10", "invalid")).toBe(false);
    expect(shouldAdvanceSyncCursor("10", "11")).toBe(true);
  });

  it("keeps organization and user coordination objects isolated", () => {
    expect(syncHubName("organization", "same-id")).toBe("org:same-id");
    expect(syncHubName("user", "same-id")).toBe("user:same-id");
    expect(syncHubName("organization", "same-id")).not.toBe(
      syncHubName("user", "same-id"),
    );
  });

  it("does not skip an additional page of retained changes", () => {
    expect(
      resolveCatchUpWindow({
        after: 100n,
        minimumReplayCursor: 50n,
        maximum: 500n,
        returnedCursors: ["120", "130"],
        hasMore: true,
      }),
    ).toEqual({ highWaterCursor: "130", resetRequired: false });
  });

  it("signals retention gaps and returns a reset high water", () => {
    expect(
      resolveCatchUpWindow({
        after: 10n,
        minimumReplayCursor: 100n,
        maximum: 500n,
        returnedCursors: [],
        hasMore: false,
      }),
    ).toEqual({ highWaterCursor: "500", resetRequired: true });
    expect(
      resolveCatchUpWindow({
        after: 900n,
        minimumReplayCursor: 0n,
        maximum: 0n,
        returnedCursors: [],
        hasMore: false,
      }),
    ).toEqual({ highWaterCursor: "0", resetRequired: true });
    expect(parseSyncCursor("90071992547409931234")).toBe(
      90071992547409931234n,
    );
  });

  it("does not mistake an unpruned sequence gap for retention loss", () => {
    expect(
      resolveCatchUpWindow({
        after: 98n,
        minimumReplayCursor: 0n,
        maximum: 100n,
        returnedCursors: ["100"],
        hasMore: false,
      }),
    ).toEqual({ highWaterCursor: "100", resetRequired: false });
  });

  it("never advances past a scope change absent from the returned page", () => {
    expect(
      resolveCatchUpWindow({
        after: 100n,
        minimumReplayCursor: 0n,
        // This may include a concurrent commit not visible to the page query.
        maximum: 101n,
        returnedCursors: [],
        hasMore: false,
      }),
    ).toEqual({ highWaterCursor: "100", resetRequired: false });
  });
});
