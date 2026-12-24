import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcAnswers } from "@/test/service";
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
const serve = (entries: unknown[] = ENTRIES, answers: RpcAnswers = {}) => serveRpc({ "activity.list": { entries } as never, ...answers });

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

  const BULK = { ...entry("a", "desktop", ""), action: "update", entityType: "inventory_item_bulk", entityId: null, before: {}, after: { changed: 300, public_ids: ["ITM-1"], selling_price: "+10%" } };
  const CHANGED = Array.from({ length: 50 }, (_, index) => ({ id: `ITM-${index}`, name: `Item ${index}`, before: { version: 1, selling_price: 10 + index, unit: "pcs" }, after: { version: 2, selling_price: 11 + index, unit: "pcs" } }));

  it("unfolds the items a bulk change changed, by name with the old and the new value, and how many more there are", async () => {
    const service = serve([BULK], { "activity.listBulkItems": CHANGED });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Show details" }));
    const items = (await screen.findByText("Item 0")).closest("ul")!;
    expect([...items.children].map((row) => row.textContent)).toEqual([...CHANGED.map((_, index) => `Item ${index} ITM-${index}Selling price:${10 + index}→${11 + index}`), "and 250 more"]);
    expect(service.sent("activity.listBulkItems")).toEqual([{ id: "a", q: "" }]);
  });

  it("reads no bulk change's items before its line is unfolded, and says so when it can't", async () => {
    const service = serve([BULK], { "activity.listBulkItems": refusal("HTTP_ERROR", "No") });
    renderPage();

    const details = await screen.findByRole("button", { name: "Show details" });
    expect(service.sent("activity.listBulkItems")).toEqual([]);
    fireEvent.click(details);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("finds a bulk change and its undo by an item it changed, and lists that item first", async () => {
    const undo = { ...BULK, id: "b", action: "reverse", before: null, after: null, reversalOfId: "a" };
    const service = serve([undo, { ...BULK, reversedAt: 1 }, entry("c", "desktop", "Maria Example")], { "activity.findBulkChanges": ["a"], "activity.listBulkItems": CHANGED });
    renderPage();

    await screen.findByText("Created · Customer");
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.change(screen.getByPlaceholderText("Search by entity, ID or person…"), { target: { value: "Item 49" } });
    await waitFor(() => expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([expect.stringContaining("Reversed · Inventory bulk change"), expect.stringContaining("Updated · Inventory bulk change")]));
    expect(service.sent("activity.findBulkChanges")).toEqual([{ q: "Item 49" }]);
    fireEvent.click(screen.getByRole("button", { name: "Show details" }));
    await waitFor(() => expect(service.sent("activity.listBulkItems")).toEqual([{ id: "a", q: "Item 49" }]));
  });

  it("shows a bulk change as one line: how many it changed and to what, with one way back", async () => {
    serve([BULK], { "activity.listBulkItems": [] });
    renderPage();

    expect(await screen.findByText("300 items")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Updated · Inventory bulk change"));
    expect(screen.getByText("Selling price:")).toBeInTheDocument();
    expect(screen.getByText("+10%")).toBeInTheDocument();
    expect(screen.queryByText(/ITM-1/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reverse" })).toBeInTheDocument();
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
