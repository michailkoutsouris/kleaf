import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { Breakdown, CompareBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, seriesPeriods } from "@/components/ui/metric-tile";

const figure = (title: string) => screen.getByText(title).closest<HTMLElement>(".korvin-metric-tile")!;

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

describe("MetricTile variants", () => {
  it("hero and compare tiles show the change on the span before, signed, and nothing when there was nothing before", () => {
    render(
      <>
        <MetricTile variant="hero" title="Sales" value="€12.00" hint="Yesterday €10.00" change={{ current: 12, previous: 10 }} />
        <MetricTile variant="compare" title="This Month" value="€80.00" change={{ current: 80, previous: 100 }} chart={<CompareBars current={80} previous={100} labels={["This month", "Last month"]} />} />
        <MetricTile variant="hero" title="New" value="€5.00" change={{ current: 5, previous: 0 }} />
        <MetricTile title="Plain" value="€12.00" change={{ current: 12, previous: 10 }} />
      </>,
    );
    expect(figure("Sales")).toHaveAttribute("data-variant", "hero");
    expect(figure("Sales")).toHaveTextContent("+20%");
    expect(figure("This Month")).toHaveTextContent("-20%");
    expect(figure("New")).not.toHaveTextContent("%");
    // A standard tile has no change chip: its line already names the span before.
    expect(figure("Plain")).not.toHaveTextContent("%");
  });

  it("seriesPeriods gives each period the change a hero shows", async () => {
    const series = Array.from({ length: 60 }, (_, index) => (index === 59 ? 3 : index === 58 ? 2 : 0));
    render(<MetricTile variant="hero" title="Orders" periods={seriesPeriods(series, { format: String })} />);
    expect(figure("Orders")).toHaveTextContent("3+50%Yesterday 2");
  });

  it("a progress tile reads as a part of its whole, with the meter's share", () => {
    render(<MetricTile variant="progress" title="Active Items" value="42" unit={ofTotal("120")} chart={<Meter part={42} total={120} />} />);
    expect(figure("Active Items")).toHaveTextContent("42of 12035%");
  });

  it("a linked progress tile is described by its share too", () => {
    render(
      <MemoryRouter>
        <MetricTile variant="progress" title="Active Items" value="42" unit={ofTotal("120")} to="/items" chart={<Meter part={42} total={120} />} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Active Items" })).toHaveAccessibleDescription("42 of 120 35%");
  });

  it("a breakdown tile names each part with its figure, and a linked tile is described by them", () => {
    render(
      <MemoryRouter>
        <MetricTile
          variant="breakdown"
          title="Quotes"
          value="5"
          to="/quotes"
          chart={
            <Breakdown
              segments={[
                { key: "draft", label: "Draft", value: 3, display: "3", tone: "muted" },
                { key: "sent", label: "Sent", value: 2, display: "2", tone: "accent" },
                { key: "accepted", label: "Accepted", value: 0, display: "0", tone: "success" },
              ]}
            />
          }
        />
      </MemoryRouter>,
    );
    const legend = within(figure("Quotes")).getByRole("list");
    expect(within(legend).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Draft3", "Sent2", "Accepted0"]);
    expect(screen.getByRole("link", { name: "Quotes" })).toHaveAccessibleDescription("5 Draft 3 Sent 2 Accepted 0");
  });

  it("an attention tile names its first records, counts the rest and takes its tone while it has any", () => {
    const items = ["Bolts", "Nuts", "Washers", "Screws", "Rivets"].map((name, index) => ({ key: name, label: name, detail: `${index} left` }));
    render(
      <>
        <MetricTile variant="attention" tone="danger" title="Low Stock" value="5" items={items} />
        <MetricTile variant="attention" title="Few" value="2" items={items.slice(0, 2)} />
        <MetricTile variant="attention" title="None" value="0" items={[]} />
      </>,
    );
    const rows = within(figure("Low Stock")).getAllByRole("listitem").map((item) => item.textContent);
    // Three lines at most: two names and the count of the rest.
    expect(rows).toEqual(["Bolts0 left", "Nuts1 left", "3 more"]);
    expect(figure("Low Stock")).toHaveAttribute("data-alert", "danger");

    expect(within(figure("Few")).getAllByRole("listitem")).toHaveLength(2);
    expect(figure("Few")).toHaveAttribute("data-alert", "warning");

    expect(figure("None")).toHaveTextContent("All clear");
    expect(figure("None")).not.toHaveAttribute("data-alert");
  });

  it("an attention tile's records belong to its view: a period without them shows its chart", async () => {
    const user = userEvent.setup();
    render(
      <MetricTile
        variant="attention"
        title="Mismatch"
        periods={{
          all: { value: "€4.00", items: [{ key: "a", label: "1 Nov", detail: "€4.00" }] },
          today: { value: "€0.00", chart: <svg data-testid="bars" /> },
        }}
      />,
    );
    expect(figure("Mismatch")).toHaveTextContent("1 Nov");
    await user.click(screen.getByRole("button", { name: /Change the period of Mismatch/ }));
    expect(figure("Mismatch")).not.toHaveTextContent("1 Nov");
    expect(screen.getByTestId("bars")).toBeInTheDocument();
    expect(figure("Mismatch")).not.toHaveAttribute("data-alert");
  });

  it("a status tile is a fact without a chart", () => {
    render(<MetricTile variant="status" title="Customer since" value="1 Mar 2024" hint="2 years ago" />);
    expect(figure("Customer since")).toHaveAttribute("data-variant", "status");
    expect(figure("Customer since")).toHaveTextContent("1 Mar 20242 years ago");
  });
});
