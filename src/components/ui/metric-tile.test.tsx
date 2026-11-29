import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { MetricTile, seriesPeriods } from "@/components/ui/metric-tile";

const figure = (title: string) => screen.getByText(title).closest(".korvin-metric-tile")!;

describe("MetricTile", () => {
  it("shows its label, figure, unit and line without adding a heading to the page outline", () => {
    render(<MetricTile title="Total Customers" value="42" unit="people" hint="Last 30 days" />);

    expect(screen.getByText("Total Customers")).toBeInTheDocument();
    expect(figure("Total Customers")).toHaveTextContent("42people");
    expect(screen.getByText("Last 30 days")).toBeInTheDocument();
    // A label is not a section: as a heading it would skip levels under the page's h1.
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    // Nothing to open, nothing to switch: no control at all.
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("holds the figure's and the chart's places while loading", () => {
    render(<MetricTile title="Sales" value="€10.00" hint="Yesterday €5.00" chart={<svg data-testid="chart" />} loading />);

    expect(screen.getByText("Sales")).toBeInTheDocument();
    expect(screen.queryByText("€10.00")).not.toBeInTheDocument();
    expect(screen.queryByText("Yesterday €5.00")).not.toBeInTheDocument();
    expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
    expect(figure("Sales").querySelectorAll(".korvin-skeleton")).toHaveLength(3);
  });

  it("cycles its periods from the switch, which names what it changes", async () => {
    const user = userEvent.setup();
    render(
      <MetricTile
        title="Revenue"
        periods={{
          all: { value: "€900.00", hint: "By month" },
          today: { value: "€10.00", hint: "Yesterday €5.00" },
          "7d": { value: "€70.00" },
          "30d": { value: "€300.00" },
        }}
      />,
    );

    const switcher = screen.getByRole("button", { name: /All time\. Change the period of Revenue/ });
    expect(figure("Revenue")).toHaveTextContent("€900.00");
    expect(figure("Revenue")).toHaveTextContent("By month");

    await user.click(switcher);
    expect(switcher).toHaveAccessibleName("Today. Change the period of Revenue");
    expect(figure("Revenue")).toHaveTextContent("€10.00");
    expect(figure("Revenue")).toHaveTextContent("Yesterday €5.00");

    await user.click(switcher);
    expect(figure("Revenue")).toHaveTextContent("€70.00");
    await user.click(switcher);
    expect(figure("Revenue")).toHaveTextContent("€300.00");
    // Back round to the start.
    await user.click(switcher);
    expect(figure("Revenue")).toHaveTextContent("€900.00");
  });

  it("opens on the period it is given", () => {
    render(<MetricTile title="Sales" periods={{ today: { value: "1" }, "7d": { value: "7" } }} defaultPeriod="7d" />);
    expect(screen.getByRole("button", { name: /^7 days\./ })).toBeInTheDocument();
    expect(figure("Sales")).toHaveTextContent("7");
  });

  it("is one link to the list behind it, described by its figure, and the switch does not follow it", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route
            path="/dashboard"
            element={
              <MetricTile
                title="Sales"
                to="/operations/register-closure"
                periods={{ today: { value: "€10.00", hint: "Yesterday €5.00" }, "7d": { value: "€70.00" } }}
              />
            }
          />
          <Route path="/operations/register-closure" element={<p>Register closures</p>} />
        </Routes>
      </MemoryRouter>,
    );

    const link = screen.getByRole("link", { name: "Sales" });
    expect(link).toHaveAccessibleDescription("€10.00 Yesterday €5.00");

    await user.click(screen.getByRole("button", { name: /Change the period of Sales/ }));
    expect(screen.getByText("€70.00")).toBeInTheDocument();
    expect(screen.queryByText("Register closures")).not.toBeInTheDocument();

    await user.click(link);
    expect(screen.getByText("Register closures")).toBeInTheDocument();
  });

  it("is one button when its list is on the same page", async () => {
    const onSelect = vi.fn();
    render(<MetricTile title="VIP Customers" value="2" onSelect={onSelect} />);

    await userEvent.setup().click(screen.getByRole("button", { name: "VIP Customers" }));
    expect(onSelect).toHaveBeenCalledOnce();
  });
});

describe("seriesPeriods", () => {
  it("gives each day period its total, the span before it and the days to draw", () => {
    // 60 days: 1 a day, except 5 today and 2 yesterday.
    const series = Array.from({ length: 60 }, (_, index) => (index === 59 ? 5 : index === 58 ? 2 : 1));
    const views = seriesPeriods(series, { format: String });

    render(
      <>
        {(["today", "7d", "30d"] as const).map((period) => (
          <MetricTile key={period} title={period} value={views[period].value} hint={views[period].hint} />
        ))}
      </>,
    );
    expect(figure("today")).toHaveTextContent("5Yesterday 2");
    expect(figure("7d")).toHaveTextContent("12Previous 7 days 7"); // 5 + 2 + 5×1, then 7×1
    expect(figure("30d")).toHaveTextContent("35Previous 30 days 30");
  });
});
