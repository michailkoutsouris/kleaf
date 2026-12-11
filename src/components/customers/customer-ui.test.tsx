import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CustomerSegmentBadge } from "@/components/customers/customer-ui";
import { setLanguage } from "@/lib/i18n";
import {
  CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD,
  CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD,
} from "@/shared/customer-segments";
import { formatMoney } from "@/lib/formats";

// The business currency is pounds sterling, so no amount may come out in euros.
vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));

describe("CustomerSegmentBadge", () => {
  beforeEach(() => {
    setLanguage("en");
  });

  const tipOf = (label: string) => screen.getByText(label).closest("[data-tip]")?.getAttribute("data-tip") ?? "";

  it("gives the VIP badge its criteria as a tip, in the business currency", () => {
    const formattedThreshold = formatMoney(CUSTOMER_SEGMENT_VIP_TOTAL_PURCHASES_THRESHOLD, "GBP");
    expect(formattedThreshold).toMatch(/^£/);

    render(<CustomerSegmentBadge segment="vip" />);

    expect(tipOf("VIP")).toContain(formattedThreshold);
    expect(tipOf("VIP")).not.toContain("\u20ac");
  });

  it("gives regular its criteria and keeps inactive copy conservative", () => {
    const { unmount } = render(<CustomerSegmentBadge segment="regular" />);
    expect(tipOf("Regular")).toContain(String(CUSTOMER_SEGMENT_REGULAR_VISITS_THRESHOLD));
    unmount();

    render(<CustomerSegmentBadge segment="inactive" />);
    expect(tipOf("Inactive")).toContain("not assigned by the current automatic sales rules");
  });
});
