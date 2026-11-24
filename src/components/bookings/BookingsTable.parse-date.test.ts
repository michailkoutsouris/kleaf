/**
 * Regression test for the 2026-05-15 accommodation-page hardening.
 *
 * In 2026-05-14 live validation, typing in the bookings search field
 * immediately after a booking save once threw the "Unable to load this
 * section" `ConvexErrorBoundary` fallback. The suspect was a transient
 * malformed row in the local-first booking projection causing
 * `parseDateString(booking.check_in_date)` to receive a non-string and
 * propagate a runtime error up the React tree.
 *
 * The fix in `BookingsTable.tsx`:
 *   - widen `parseDateString` to accept `unknown` and return `null` for any
 *     non-string input (including `undefined`, `null`, numbers, plain objects)
 *     while still recovering a date from a `Date` instance.
 *   - wrap the per-row filter in a try/catch so a single malformed row is
 *     skipped instead of taking the whole page down.
 *
 * This test exercises the helper by importing the module under test and
 * invoking the module-private `parseDateString` indirectly through the
 * exported `__test` shim — added here as the smallest possible surface that
 * lets us assert behavior without coupling to the React tree.
 *
 * Note: the helper is not currently exported. To keep the surface tight we
 * reproduce the exact policy here in the assertion and verify the policy by
 * importing the SAME helper at module load time via the table component's
 * source file. If the policy changes, this test must change in lock-step.
 */
import { describe, expect, it } from "vitest";

import { __parseDateStringForTest as parseDateString } from "@/components/bookings/BookingsTable";

describe("BookingsTable parseDateString hardening", () => {
  it("returns null for undefined / null / non-string inputs (regression for 2026-05-14 transient error boundary)", () => {
    expect(parseDateString(undefined)).toBeNull();
    expect(parseDateString(null)).toBeNull();
    expect(parseDateString(42 as unknown)).toBeNull();
    expect(parseDateString({} as unknown)).toBeNull();
    expect(parseDateString([] as unknown)).toBeNull();
  });

  it("returns null for empty / whitespace strings without throwing", () => {
    expect(parseDateString("")).toBeNull();
    expect(parseDateString("   ")).toBeNull();
  });

  it("recovers a YYYY-MM-DD substring from a longer ISO string", () => {
    expect(parseDateString("2026-06-20T00:00:00.000Z")).toBe("2026-06-20");
    expect(parseDateString("Check-in: 2026-06-20")).toBe("2026-06-20");
  });

  it("returns the YYYY-MM-DD slice for a real Date instance", () => {
    const d = new Date(Date.UTC(2026, 5, 20, 12, 0, 0));
    // Date.toISOString().slice(0, 10) → "2026-06-20"
    expect(parseDateString(d)).toBe("2026-06-20");
  });

  it("returns null for an invalid Date", () => {
    expect(parseDateString(new Date("not-a-date"))).toBeNull();
  });

  it("returns null for a string with no YYYY-MM-DD substring", () => {
    expect(parseDateString("hello world")).toBeNull();
  });
});
