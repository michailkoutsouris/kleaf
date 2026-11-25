import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CollapsibleRegion } from "@/components/ui/collapsible";

describe("CollapsibleRegion", () => {
  it("keeps its content out of reach while shut: hidden from assistive tech and inert, so nothing in it takes focus", () => {
    render(
      <CollapsibleRegion open={false}>
        <a href="/customer">Contact details</a>
      </CollapsibleRegion>,
    );

    expect(screen.queryByRole("link", { name: "Contact details" })).not.toBeInTheDocument();
    expect(screen.getByText("Contact details").closest("[inert]")).not.toBeNull();
  });

  it("puts its content back in reach once open", () => {
    render(
      <CollapsibleRegion open>
        <a href="/customer">Contact details</a>
      </CollapsibleRegion>,
    );

    const link = screen.getByRole("link", { name: "Contact details" });
    expect(link.closest("[inert]")).toBeNull();
  });
});
