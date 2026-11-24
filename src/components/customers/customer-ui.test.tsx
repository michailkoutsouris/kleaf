import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CustomerCountryFigure,
  CustomerSegmentBadge,
  getCustomerAddress,
} from "@/components/customers/customer-ui";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setLanguage } from "@/lib/i18n";
import { getCachedSettings } from "@/lib/storage";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatMoney, getCurrencyLocale } from "@/shared/currency";

const geocodeState = vi.hoisted(() => ({
  coordinates: [37.9838, 23.7275] as [number, number] | null,
  zoom: 11,
  isLoading: false,
}));

vi.mock("@/hooks/use-geocode", () => ({
  useGeocode: () => ({
    coordinates: geocodeState.coordinates,
    zoom: geocodeState.zoom,
    tier: geocodeState.coordinates ? "city" : "none",
    isLoading: geocodeState.isLoading,
  }),
}));

vi.mock("@/components/ui/map", () => ({
  Map: ({
    children,
    className,
    center,
    zoom,
  }: {
    children?: React.ReactNode;
    className?: string;
    center: [number, number];
    zoom: number;
  }) => (
    <div
      data-testid="customer-country-map"
      data-center={center.join(",")}
      data-zoom={String(zoom)}
      className={className}
    >
      {children}
    </div>
  ),
  MapTileLayer: () => <div data-testid="customer-country-map-tile-layer" />,
  MapMarker: ({ position }: { position: [number, number] }) => (
    <div
      data-testid="customer-country-map-marker"
      data-position={position.join(",")}
    />
  ),
}));

describe("CustomerCountryFigure", () => {
  beforeEach(() => {
    geocodeState.coordinates = [37.9838, 23.7275];
    geocodeState.zoom = 11;
    geocodeState.isLoading = false;
    setLanguage("en");
  });

  it("renders the country map card for a supported country", () => {
    render(
      <CustomerCountryFigure
        country="GRC"
        city="Athens"
        className="min-h-[240px]"
      />,
    );

    expect(screen.getByTestId("customer-country-map")).toBeInTheDocument();
    expect(screen.getByTestId("customer-country-map")).toHaveAttribute(
      "data-center",
      "37.9838,23.7275",
    );
    expect(
      screen.getByTestId("customer-country-map-marker"),
    ).toBeInTheDocument();
    expect(screen.getByText("Greece")).toBeInTheDocument();
    expect(screen.getByText("Athens")).toBeInTheDocument();
  });

  it("renders a graceful fallback for an unsupported country", () => {
    geocodeState.coordinates = null;

    render(
      <CustomerCountryFigure
        country="Atlantis"
        city="Unknown"
        className="min-h-[240px]"
      />,
    );

    expect(screen.getByText("Country preview unavailable")).toBeInTheDocument();
    expect(
      screen.getByText(
        "We couldn't match this country to a supported outline yet.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("customer-country-map"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Atlantis")).toBeInTheDocument();
    expect(screen.getByText("Unknown")).toBeInTheDocument();
  });

  it("renders a graceful fallback when the country is missing", () => {
    geocodeState.coordinates = null;

    render(
      <CustomerCountryFigure
        country={null}
        city={null}
        className="min-h-[240px]"
      />,
    );

    expect(
      screen.getByText("Add a customer country to show the geographic view."),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("customer-country-map"),
    ).not.toBeInTheDocument();
  });

  it("formats customer addresses like the shared address autocomplete display", () => {
    expect(
      getCustomerAddress({
        id: "CUS-AAAABBBB",
        store_id: 1,
        customer_type: "individual",
        full_name: "Alice Doe",
        company_name: null,
        tax_id: null,
        tax_office: null,
        email: null,
        phone: null,
        address: "42 Ermou Street",
        city: "Athens",
        postal_code: "10563",
        country: "GRC",
        customer_since: "2025-01-01",
        last_purchase_date: null,
        total_purchases: 0,
        total_visits: 0,
        average_purchase_value: 0,
        customer_segment: "new",
        preferred_contact_method: "email",
        marketing_consent: false,
        notes: null,
        is_active: true,
        created_at: "2025-01-01T00:00:00.000Z",
        updated_at: "2025-01-01T00:00:00.000Z",
        created_by: 1,
      }),
    ).toBe("42 Ermou Street, 10563 Athens, Greece");
  });

  it("shows VIP segment criteria on hover without changing the badge label", async () => {
    const user = userEvent.setup();
    const formattedThreshold = formatMoney(
      CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
      getCachedSettings().currency,
      { locale: getCurrencyLocale("en") },
    );

    render(
      <TooltipProvider delayDuration={0}>
        <CustomerSegmentBadge segment="vip" />
      </TooltipProvider>,
    );

    const badge = screen.getByText("VIP");
    expect(badge).toBeInTheDocument();

    await user.hover(badge);

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("VIP");
    expect(tooltip).toHaveTextContent(formattedThreshold);
  });

  it("shows regular criteria on hover and keeps inactive copy conservative", async () => {
    const user = userEvent.setup();

    const { unmount } = render(
      <TooltipProvider delayDuration={0}>
        <CustomerSegmentBadge segment="regular" />
      </TooltipProvider>,
    );

    const regularBadge = screen.getByText("Regular");
    const regularTrigger = regularBadge.parentElement as HTMLElement;

    expect(regularBadge).not.toHaveAttribute("tabindex", "0");
    expect(regularTrigger).toHaveAttribute("tabindex", "-1");

    await user.hover(regularTrigger);

    let tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(
      String(CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD),
    );

    unmount();

    render(
      <TooltipProvider delayDuration={0}>
        <CustomerSegmentBadge segment="inactive" />
      </TooltipProvider>,
    );

    const inactiveBadge = screen.getByText("Inactive");
    const inactiveTrigger = inactiveBadge.parentElement as HTMLElement;

    expect(inactiveBadge).not.toHaveAttribute("tabindex", "0");
    expect(inactiveTrigger).toHaveAttribute("tabindex", "-1");

    await user.hover(inactiveTrigger);

    tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(
      "not assigned by the current automatic sales rules",
    );
  });
});
