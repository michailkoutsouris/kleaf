import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MetricTile } from "@/components/ui/metric-tile";

describe("MetricTile", () => {
  it("shows its label and value without adding a heading to the page outline", () => {
    render(<MetricTile title="Total Customers" value="42" />);

    expect(screen.getByText("Total Customers")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    // A label is not a section: as a heading it would skip levels under the page's h1.
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });
});
