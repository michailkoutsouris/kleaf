/**
 * Reproduction test for the 2026-05-15 accommodation transient error
 * boundary. The full setup behind the original error is hard to recreate
 * synthetically, but the symptom is well defined: typing in the bookings
 * search field while the local-first projection briefly carries a
 * malformed row caused `parseDateString(booking.check_in_date)` (or other
 * row accessors) to throw, propagating to ConvexErrorBoundary.
 *
 * The hardening fix in `BookingsTable.tsx`:
 *  - widen `parseDateString` to accept `unknown`, returning null for
 *    non-string / non-Date inputs.
 *  - wrap the per-row filter callback in `try / catch`, skipping any row
 *    that throws (with a `console.warn`) rather than letting the throw
 *    propagate.
 *
 * This test renders the real `BookingsTable` with a mix of well-formed
 * rows AND deliberately malformed rows, types in the search field, and
 * asserts that:
 *  - no error is thrown
 *  - the well-formed row remains visible
 *  - the malformed rows are silently filtered out
 *  - the search input continues to work after the malformed row is present
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import BookingsTable from "@/components/bookings/BookingsTable";
import type { Booking } from "@/lib/storage";

beforeAll(() => {
  // Radix uses Pointer Events methods that jsdom does not implement.
  const proto = HTMLElement.prototype as unknown as {
    hasPointerCapture?: (id: number) => boolean;
    setPointerCapture?: (id: number) => void;
    releasePointerCapture?: (id: number) => void;
    scrollIntoView?: () => void;
  };
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => {};
  proto.releasePointerCapture ??= () => {};
  proto.scrollIntoView ??= () => {};
});

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined }) }));

const goodBooking: Booking = {
  id: "BKG-OK01",
  property_name: "Sea View Studio",
  platform_booking_id: "abnb-123",
  platform_confirmation_code: "ABC123",
  guest_name: "LFST Guest A",
  guest_tax_id: "",
  platform: "airbnb",
  check_in_date: "2026-06-20",
  check_out_date: "2026-06-22",
  num_nights: 2,
  num_guests: 2,
  total_price: 240,
  tourist_tax: 3,
  net_amount: 237,
  guest_service_fee: 0,
  host_service_fee: 0,
  gross_revenue: 240,
} as unknown as Booking;

const malformedRows: Booking[] = [
  // Missing `id`, non-string `check_in_date` → would previously throw in
  // `parseDateString` / `booking.id.toLowerCase()`.
  {
    property_name: "Bad Row A",
    check_in_date: undefined,
    check_out_date: null,
    platform: "booking",
    guest_name: "Bad A",
    total_price: 100,
  } as unknown as Booking,
  // `check_in_date` is a Date object (also non-string) and `id` is a number.
  {
    id: 42,
    property_name: "Bad Row B",
    check_in_date: new Date("2026-07-04T00:00:00.000Z"),
    check_out_date: 0,
    guest_name: "Bad B",
    platform: "booking",
    total_price: 200,
  } as unknown as Booking,
];

describe("BookingsTable hardens malformed rows during search (2026-05-15)", () => {
  it("does not throw when typing in search with malformed rows in the list", async () => {
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});
    const user = userEvent.setup();
    render(
      <BookingsTable
        bookings={[...malformedRows, goodBooking]}
        onEdit={() => {}}
        onUpdate={() => {}}
      />,
    );

    // Good row is visible up front.
    expect(screen.getByText("LFST Guest A")).toBeInTheDocument();

    // Typing a substring that only the good row contains.
    const search = screen.getByPlaceholderText(/search bookings/i);
    await user.type(search, "lfst");

    // The good row stays, no error boundary takes over.
    await waitFor(() => {
      expect(screen.getByText("LFST Guest A")).toBeInTheDocument();
    });
    // Malformed rows must not be matched.
    expect(screen.queryByText("Bad A")).toBeNull();
    expect(screen.queryByText("Bad B")).toBeNull();

    consoleWarnSpy.mockRestore();
  });

  it("does not throw when clearing the search after a malformed-row interaction", async () => {
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});
    const user = userEvent.setup();
    render(
      <BookingsTable
        bookings={[...malformedRows, goodBooking]}
        onEdit={() => {}}
        onUpdate={() => {}}
      />,
    );
    const search = screen.getByPlaceholderText(/search bookings/i);
    await user.type(search, "lfst");
    await user.clear(search);

    // Once cleared, the good row must still be visible.
    expect(screen.getByText("LFST Guest A")).toBeInTheDocument();
    consoleWarnSpy.mockRestore();
  });
});
