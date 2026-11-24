import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking } from "@/lib/storage";

const useRpcQueryMock = vi.fn();
const toastSpy = vi.fn();
const fetchMock = vi.fn();

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    hasOrganization: true,
  }),
}));

vi.mock("@/hooks/useOrgRole", () => ({
  useOrgRole: () => ({
    canEdit: true,
  }),
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({
    toast: toastSpy,
  }),
}));

vi.mock("@/components/bookings/BookingDialog", () => ({
  default: () => null,
}));



vi.mock("@/components/services/ServicePageShell", () => ({
  OPERATION_PAGE_ACCENTS: {
    accommodation: "none",
  },
  ServicePageShell: ({
    metrics,
    children,
    showInitialSkeleton,
    initialSkeleton,
    showEmptyState,
    emptyState,
  }: {
    metrics?: React.ReactNode;
    children?: React.ReactNode;
    showInitialSkeleton?: boolean;
    initialSkeleton?: React.ReactNode;
    showEmptyState?: boolean;
    emptyState?: React.ReactNode;
  }) => (
    <div>
      {showInitialSkeleton ? initialSkeleton : null}
      {!showInitialSkeleton ? metrics : null}
      {!showInitialSkeleton ? (showEmptyState ? emptyState : children) : null}
    </div>
  ),
  ServicePageInitialSkeleton: () => <div data-testid="service-page-skeleton" />,
}));

import AccommodationService from "@/pages/services/AccommodationService";

const BOOKINGS_FIXTURES: Booking[] = [
  {
    id: "BKG-AAAABBBB",
    store_id: 1,
    platform: "airbnb",
    platform_booking_id: "AB-001",
    platform_confirmation_code: "AIR-CODE",
    property_name: "Alpha Villa",
    guest_name: "Alice",
    guest_email: "alice@example.com",
    guest_phone: "",
    guest_country: "GR",
    guest_tax_id: "",
    check_in_date: "2026-03-10",
    check_out_date: "2026-03-12",
    num_nights: 2,
    num_guests: 2,
    total_price: 120,
    currency: "EUR",
    net_amount: 100,
    environment_tax: 4,
    guest_service_fee: 0,
    host_service_fee: 0,
    gross_revenue: 120,
    booking_status: "confirmed",
    booking_date: "2026-03-01",
    created_at: "2026-03-01T00:00:00.000Z",
    updated_at: "2026-03-01T00:00:00.000Z",
    synced_at: "2026-03-01T00:00:00.000Z",
  },
  {
    id: "BKG-AAAABBBC",
    store_id: 1,
    platform: "booking_com",
    platform_booking_id: "BC-111",
    platform_confirmation_code: "BOOK-CODE",
    property_name: "Beta Loft",
    guest_name: "Bob",
    guest_email: "bob@example.com",
    guest_phone: "",
    guest_country: "GR",
    guest_tax_id: "",
    check_in_date: "2026-03-15",
    check_out_date: "2026-03-19",
    num_nights: 4,
    num_guests: 3,
    total_price: 200,
    currency: "EUR",
    net_amount: 180,
    environment_tax: 6,
    guest_service_fee: 0,
    host_service_fee: 0,
    gross_revenue: 200,
    booking_status: "confirmed",
    booking_date: "2026-03-02",
    created_at: "2026-03-02T00:00:00.000Z",
    updated_at: "2026-03-02T00:00:00.000Z",
    synced_at: "2026-03-02T00:00:00.000Z",
  },
  {
    id: "BKG-AAAABBBD",
    store_id: 1,
    platform: "airbnb",
    platform_booking_id: "AB-999",
    platform_confirmation_code: "AIR-LAST",
    property_name: "Gamma Studio",
    guest_name: "Cara",
    guest_email: "cara@example.com",
    guest_phone: "",
    guest_country: "GR",
    guest_tax_id: "",
    check_in_date: "2026-03-20",
    check_out_date: "2026-03-21",
    num_nights: 1,
    num_guests: 1,
    total_price: 90,
    currency: "EUR",
    net_amount: 75,
    environment_tax: 3,
    guest_service_fee: 0,
    host_service_fee: 0,
    gross_revenue: 90,
    booking_status: "confirmed",
    booking_date: "2026-03-03",
    created_at: "2026-03-03T00:00:00.000Z",
    updated_at: "2026-03-03T00:00:00.000Z",
    synced_at: "2026-03-03T00:00:00.000Z",
  },
];

const getCredentialsResponse = (
  payload: unknown = { credentials: [] },
  ok = true,
) => ({
  ok,
  json: vi.fn().mockResolvedValue(payload),
});

describe("/operations/accommodation", () => {
  beforeEach(() => {
    toastSpy.mockReset();
    useRpcQueryMock.mockReset();
    fetchMock.mockReset();

    useRpcQueryMock.mockReturnValue({
      data: {
        bookings: BOOKINGS_FIXTURES,
      },
    });

    fetchMock.mockResolvedValue(getCredentialsResponse());
    vi.stubGlobal("fetch", fetchMock);
  });

  it("filters All Bookings by search/listing/platform and updates showing count", async () => {
    const user = userEvent.setup();

    render(<AccommodationService />);

    expect(await screen.findByText("Showing 3 of 3 items")).toBeInTheDocument();
    const bookingsTable = screen.getByRole("table");
    const tableToolbar = screen.getByRole("toolbar");

    await user.click(
      within(tableToolbar).getByRole("button", { name: "Listing" }),
    );

    const filterPopover = await screen.findByRole("dialog");
    await user.click(within(filterPopover).getByText("Alpha Villa"));

    await waitFor(() => {
      expect(screen.getByText("Showing 1 of 3 items")).toBeInTheDocument();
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
      expect(screen.getByText("Showing 1 of 3 items")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Beta Loft")).toBeInTheDocument();
    });

    await user.click(
      within(tableToolbar).getByRole("button", { name: "Platform" }),
    );
    const reopenedFilterPopover = await screen.findByRole("dialog");
    await user.click(within(reopenedFilterPopover).getByText("airbnb"));

    await waitFor(() => {
      expect(screen.getByText("Showing 0 of 3 items")).toBeInTheDocument();
      expect(
        screen.getByText("No bookings match your search"),
      ).toBeInTheDocument();
    });

    await user.keyboard("{Escape}");
    await user.click(
      within(tableToolbar).getByRole("button", { name: "Clear all" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Showing 3 of 3 items")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Alpha Villa")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Beta Loft")).toBeInTheDocument();
      expect(within(bookingsTable).getByText("Gamma Studio")).toBeInTheDocument();
    });
  });

  it("keeps cached bookings visible while the accommodation page syncs in the background", () => {
    useRpcQueryMock.mockReturnValue({
      data: {
        bookings: BOOKINGS_FIXTURES,
      },
      isSyncing: true,
      isPending: false,
    });

    render(<AccommodationService />);

    expect(screen.queryByTestId("service-page-skeleton")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 3 of 3 items")).toBeInTheDocument();
    expect(screen.getByText("Alpha Villa")).toBeInTheDocument();
  });

  it("sorts All Bookings by listing name in both directions", async () => {
    const user = userEvent.setup();

    render(<AccommodationService />);

    expect(await screen.findByText("Showing 3 of 3 items")).toBeInTheDocument();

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

  it("keeps integration sections collapsed by default and reveals Booking.com empty state when expanded", async () => {
    const user = userEvent.setup();

    render(<AccommodationService />);

    expect(
      screen.queryByText("No Booking.com integrations configured"),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Expand Booking.com Integration" }),
    );

    expect(
      await screen.findByText("No Booking.com integrations configured"),
    ).toBeInTheDocument();
  });
});
