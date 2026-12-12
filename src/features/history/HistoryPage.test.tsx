import { fireEvent, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";
import HistoryPage from "./HistoryPage";

const entry = (id: string, changeSource: string, entityLabel: string) => ({
  id,
  createdAt: Date.UTC(2026, 10, 24, 10),
  changeSource,
  action: "create",
  entityType: "customer",
  entityId: `CUS-${id.toUpperCase().padEnd(8, "A")}`,
  entityLabel,
  before: null,
  after: { full_name: entityLabel },
  reversedAt: null,
  reversalOfId: null,
  reversible: true,
});

const ENTRIES = [entry("a", "desktop", "Maria Example"), entry("b", "mcp:Claude Desktop", "Nikos Example"), entry("c", "mcp:Bookkeeper", "Eleni Example")];

/** The local service: the activity log holds `entries`. */
const serve = (entries: unknown[] = ENTRIES) => serveRpc({ "activity.list": { entries } as never });

const renderPage = () =>
  renderInApp(
    <MemoryRouter initialEntries={["/operations/history"]}>
      <Routes>
        <Route path="/operations/history" element={<HistoryPage />} />
        <Route path="/operations/customers/customer/:id" element={<p>Customer page</p>} />
        <Route path="/settings/organization" element={<p>Settings page</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe("HistoryPage", () => {
  it("shows where each change came from in place of a person", async () => {
    serve();
    renderPage();

    expect(await screen.findByText("Desktop app")).toBeInTheDocument();
    expect(screen.getByText("MCP: Claude Desktop")).toBeInTheDocument();
    expect(screen.getByText("MCP: Bookkeeper")).toBeInTheDocument();
    expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
  });

  it("gives each row its time under the day's heading, not the date again", async () => {
    serve();
    renderPage();

    expect(await screen.findByText(/November 24, 2026/)).toBeInTheDocument();
    const times = [...document.querySelectorAll("time")];
    expect(times).toHaveLength(3);
    for (const time of times) expect(time.textContent).not.toMatch(/2026|Nov/);
  });

  it("opens a row's record on a click, and unfolds an edit's changes instead", async () => {
    serve([
      entry("a", "desktop", "Maria Example"),
      { ...entry("b", "desktop", "Nikos Example"), action: "update", before: { full_name: "Nikos" }, after: { full_name: "Nikos Example" } },
    ]);
    renderPage();

    const details = await screen.findByRole("button", { name: "Show details" });
    fireEvent.click(screen.getByText("Updated · Customer"));
    expect(details).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText("Customer page")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Created · Customer"));
    expect(screen.getByText("Customer page")).toBeInTheDocument();
  });

  it("names a business profile change and opens Settings from it, though the profile has no id", async () => {
    serve([{ ...entry("a", "desktop", "Acme Ltd"), entityType: "business_profile", entityId: null, after: {} }]);
    renderPage();

    fireEvent.click(await screen.findByText("Created · Business profile"));
    expect(screen.getByText("Settings page")).toBeInTheDocument();
  });

  it("names an expense an expense, though it is stored as a purchase order of kind expense", async () => {
    serve([
      { ...entry("a", "desktop", "Rent"), entityType: "purchase_order", entityId: "POR-AAAAAAAA", after: { kind: "expense" } },
      { ...entry("b", "desktop", "POR-BBBBBBBB"), entityType: "purchase_order", entityId: "POR-BBBBBBBB", after: { kind: "order" } },
    ]);
    renderPage();

    expect(await screen.findByText("Created · Expense")).toBeInTheDocument();
    expect(screen.getByText("Created · Purchase order")).toBeInTheDocument();
  });
});
