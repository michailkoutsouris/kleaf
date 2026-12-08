import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CustomerSegmentBadge } from "@/components/customers/customer-ui";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setLanguage } from "@/lib/i18n";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatMoney } from "@/shared/currency";

// The business currency is pounds sterling, so no amount may come out in euros.
vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

describe("CustomerSegmentBadge", () => {
  beforeEach(() => {
    setLanguage("en");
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
