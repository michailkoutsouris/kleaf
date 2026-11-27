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
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatMoney } from "@/shared/currency";

// The business currency is pounds sterling, so no amount may come out in euros.
vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

describe("CustomerCountryFigure", () => {
  beforeEach(() => {
    setLanguage("en");
  });

  it("shows the address and the country as text, with no map and no request", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      <CustomerCountryFigure
        fullAddress="42 Ermou Street, 10563 Athens, Greece"
        country="GRC"
      />,
    );

    expect(screen.getByText("Greece")).toBeInTheDocument();
    expect(screen.getByText("42 Ermou Street, 10563 Athens")).toBeInTheDocument();
    expect(container.querySelector("img, iframe, canvas, .leaflet-container")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("names the country in the interface language and follows a language switch", () => {
    setLanguage("de");
    const { rerender } = render(<CustomerCountryFigure fullAddress="42 Ermou Street" country="GRC" />);
    expect(screen.getByText("Griechenland")).toBeInTheDocument();

    setLanguage("it");
    rerender(<CustomerCountryFigure fullAddress="42 Ermou Street" country="GRC" />);
    expect(screen.getByText("Grecia")).toBeInTheDocument();
  });

  it("shows a country it does not know as typed", () => {
    render(<CustomerCountryFigure fullAddress="1 Harbour Lane, Atlantis" country="Atlantis" />);

    expect(screen.getByText("Atlantis")).toBeInTheDocument();
    expect(screen.getByText("1 Harbour Lane")).toBeInTheDocument();
  });

  it("says nothing is recorded when there is no address or country", () => {
    render(<CustomerCountryFigure fullAddress={null} country={null} />);

    expect(screen.getAllByText("Not recorded")).toHaveLength(2);
  });

  it("formats customer addresses on one line, ending with the country name", () => {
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

  it("shows VIP segment criteria on hover, in the business currency, without changing the badge label", async () => {
    const user = userEvent.setup();
    const formattedThreshold = formatMoney(CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD, "GBP");
    expect(formattedThreshold).toMatch(/^£/);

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
    expect(tooltip.textContent).not.toContain("\u20ac");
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
