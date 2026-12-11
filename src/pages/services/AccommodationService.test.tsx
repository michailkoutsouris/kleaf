import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useRpcQueryMock = vi.fn();
const toastSpy = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

vi.mock("@/components/bookings/BookingDialog", () => ({
  default: () => null,
}));



vi.mock("@/components/services/ServicePageShell", () => ({
  ServicePageShell: ({
    breadcrumbs,
    title,
    description,
    actions,
    metrics,
    children,
    state,
  }: {
    breadcrumbs?: React.ReactNode;
    title?: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
    metrics?: React.ReactNode;
    children?: React.ReactNode;
    state?: string;
  }) => (
    <div>
      {state === "loading" ? <div data-testid="service-page-skeleton" /> : null}
      {state === "error" ? <p>Unable to load data. Please try again.</p> : null}
      {!state || state === "ready" ? (
        <>
          {metrics}
          {children}
        </>
      ) : null}
    </div>
  ),
}));

import AccommodationService from "@/pages/services/AccommodationService";

// Rows as the local service returns them (pageData.getAccommodationPageData).
const row = (overrides: Record<string, unknown>) => ({
  publicId: "BKG-AAAABBBB",
  platform: "airbnb",
  guestEmail: "guest@example.com",
  guestCountry: "GRC",
  numGuests: 2,
  currency: "EUR",
  bookingStatus: "confirmed",
  createdAt: Date.parse("2026-03-01T00:00:00.000Z"),
  ...overrides,
});

const BOOKINGS_FIXTURES = [
  row({ publicId: "BKG-AAAABBBB", platformBookingId: "AB-001", propertyName: "Alpha Villa", guestName: "Alice", checkInDate: "2026-03-10", checkOutDate: "2026-03-12", numNights: 2, totalPrice: 120, netAmount: 100, touristTax: 4 }),
  row({ publicId: "BKG-AAAABBBC", platform: "booking_com", platformBookingId: "BC-111", propertyName: "Beta Loft", guestName: "Bob", checkInDate: "2026-03-15", checkOutDate: "2026-03-19", numNights: 4, totalPrice: 200, netAmount: 180, touristTax: 6 }),
  row({ publicId: "BKG-AAAABBBD", platformBookingId: "AB-999", propertyName: "Gamma Studio", guestName: "Cara", checkInDate: "2026-03-20", checkOutDate: "2026-03-21", numNights: 1, totalPrice: 90, netAmount: 75, touristTax: 3 }),
];

describe("/operations/accommodation", () => {
  beforeEach(() => {
    toastSpy.mockReset();
    useRpcQueryMock.mockReset();

    useRpcQueryMock.mockReturnValue({
      data: {
        bookings: BOOKINGS_FIXTURES,
      },
    });
  });

  it("filters All Bookings by search/listing/platform and updates showing count", async () => {
    const user = userEvent.setup();

    render(<AccommodationService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();
    const bookingsTable = screen.getByRole("table");
    const tableToolbar = screen.getByRole("toolbar");

    await user.click(
      within(tableToolbar).getByRole("button", { name: "Listing" }),
    );

    const filterPopover = await screen.findByRole("dialog");
    await user.click(within(filterPopover).getByText("Alpha Villa"));

    await waitFor(() => {
      expect(screen.getByText("Showing 1 of 3")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Alpha Villa")).toBeInTheDocument();
      expect(within(bookingsTable).queryByText("Beta Loft")).not.toBeInTheDocument();
    });

    await user.keyboard("{Escape}");
    await user.click(
      within(tableToolbar).getByRole("button", { name: "Clear all" }),
    );

    const searchInput = screen.getByPlaceholderText(
      /Search bookings \(guest, listing, booking ID, dates, etc\.\)/i,
    );

    await user.type(searchInput, "beta");

    await waitFor(() => {
      expect(screen.getByText("Showing 1 of 3")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Beta Loft")).toBeInTheDocument();
    });

    await user.click(
      within(tableToolbar).getByRole("button", { name: "Platform" }),
    );
    const reopenedFilterPopover = await screen.findByRole("dialog");
    await user.click(within(reopenedFilterPopover).getByText("Airbnb"));

    await waitFor(() => {
      expect(screen.getByText("Showing 0 of 3")).toBeInTheDocument();
      expect(
        screen.getByText("No bookings match your search"),
      ).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");
    await user.click(
      within(tableToolbar).getByRole("button", { name: "Clear all" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Showing 3 of 3")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Alpha Villa")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Beta Loft")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Gamma Studio")).toBeInTheDocument();
    });
  });

  it("opens the list on the confirmed bookings from the Confirmed tile, clearing the table's filters", async () => {
    useRpcQueryMock.mockReturnValue({
      data: { bookings: [...BOOKINGS_FIXTURES.slice(0, 2), { ...BOOKINGS_FIXTURES[2], bookingStatus: "cancelled" }] },
    });
    const user = userEvent.setup();
    render(<AccommodationService />, { wrapper: MemoryRouter });
    await user.type(
      await screen.findByPlaceholderText(/Search bookings \(guest, listing, booking ID, dates, etc\.\)/i),
      "beta",
    );
    expect(await screen.findByText("Showing 1 of 3")).toBeInTheDocument();

    await user.click(screen.getByText("Confirmed", { exact: true }).closest("button")!);

    expect(await screen.findByText("Showing 2 of 3")).toBeInTheDocument();
    expect(screen.queryByText("Gamma Studio")).not.toBeInTheDocument();
  });

  it("keeps cached bookings visible while the accommodation page syncs in the background", () => {
    useRpcQueryMock.mockReturnValue({
      data: {
        bookings: BOOKINGS_FIXTURES,
      },
      isSyncing: true,
      isPending: false,
    });

    render(<AccommodationService />, { wrapper: MemoryRouter });

    expect(screen.queryByTestId("service-page-skeleton")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 3 of 3")).toBeInTheDocument();
    expect(screen.getByText("Alpha Villa")).toBeInTheDocument();
    // The service's rows reach the table: the guest and the stay's tourist tax.
    const alice = screen.getByRole("row", { name: /Alice/ });
    expect(alice).toHaveTextContent("2026");
    expect(screen.getByRole("columnheader", { name: /Tourist or city tax/ })).toBeInTheDocument();
    expect(alice).toHaveTextContent(/4\.00/);
  });

  it("sorts All Bookings by listing name in both directions", async () => {
    const user = userEvent.setup();

    render(<AccommodationService />, { wrapper: MemoryRouter });

    expect(await screen.findByText("Showing 3 of 3")).toBeInTheDocument();

    const bookingsTable = screen.getByRole("table");

    await user.click(
      within(bookingsTable).getByRole("button", { name: "Listing Name" }),
    );

    const rowsAsc = within(bookingsTable).getAllByRole("row");
    expect(rowsAsc[1]).toHaveTextContent("Alpha Villa");

    await user.click(
      within(bookingsTable).getByRole("button", { name: "Listing Name" }),
    );

    const rowsDesc = within(bookingsTable).getAllByRole("row");
    expect(rowsDesc[1]).toHaveTextContent("Gamma Studio");
  });
});
