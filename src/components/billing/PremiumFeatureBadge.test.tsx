import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useRpcQueryMock = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

import {
  PremiumFeatureBadge,
  PremiumFeatureLockedState,
} from "@/components/billing/PremiumFeatureBadge";

describe("PremiumFeatureBadge", () => {
  beforeEach(() => {
    useRpcQueryMock.mockReset();
  });

  it("names the locked feature and the plan required to unlock it", () => {
    useRpcQueryMock.mockReturnValue({
      data: { features: { reportBuilder: false } },
      isPending: false,
      isError: false,
    });

    render(<PremiumFeatureBadge feature="reportBuilder" />);

    expect(screen.getByText("Report builder")).toBeInTheDocument();
    expect(screen.getByText("Growth")).toBeInTheDocument();
  });

  it("hides the badge when the feature is included", () => {
    useRpcQueryMock.mockReturnValue({
      data: { features: { reportBuilder: true } },
      isPending: false,
      isError: false,
    });

    const { container } = render(<PremiumFeatureBadge feature="reportBuilder" />);

    expect(container).toBeEmptyDOMElement();
  });

  it("links a locked feature state to subscriptions and usage", () => {
    useRpcQueryMock.mockReturnValue({
      data: { features: { reportBuilder: false } },
      isPending: false,
      isError: false,
    });

    render(
      <MemoryRouter>
        <PremiumFeatureLockedState feature="reportBuilder" />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "View plans" })).toHaveAttribute(
      "href",
      "/settings/billing",
    );
  });
});
