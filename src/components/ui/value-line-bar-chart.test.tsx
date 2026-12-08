import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { ValueLineBarChart } from "@/components/ui/value-line-bar-chart";
import { setLanguage } from "@/lib/i18n";

describe("ValueLineBarChart", () => {
  beforeEach(() => {
    setLanguage("en");
  });

  it("works out the average itself and writes it with formatValue", () => {
    render(
      <ValueLineBarChart
        title="Revenue"
        average
        data={[{ label: "Jan", value: 10 }, { label: "Feb", value: 30 }]}
        formatValue={(v) => `€${v}`}
      />,
    );

    expect(screen.getByText("€20")).toBeInTheDocument();
  });

  it("shows the empty state, and no average, when no bar is above zero", () => {
    render(
      <ValueLineBarChart
        title="Revenue"
        average
        data={[{ label: "Jan", value: 0 }]}
        formatValue={(v) => `€${v}`}
        empty={<p>Nothing yet</p>}
      />,
    );

    expect(screen.getByText("Nothing yet")).toBeInTheDocument();
    expect(screen.queryByText(/Average/)).not.toBeInTheDocument();
  });
});
