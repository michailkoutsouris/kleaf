// The Inventory page's low-stock figures follow the service's rule: the
// lowStock flag it sends on each item, never a client re-count.
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PageActionsProvider, usePageActions } from "@/context/PageActionsContext";
import { queryClient } from "@/lib/query-client";
import InventoryPage from "./InventoryPage";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const item = (id: string, name: string, currentStock: number, minimumStock: number, lowStock: boolean) => ({
  id,
  sku: id,
  name,
  unit: "pcs",
  costPrice: 1,
  sellingPrice: 2,
  currentStock,
  minimumStock,
  reorderQuantity: 0,
  status: "active",
  trackStock: true,
  allowNegativeStock: false,
  lowStock,
  createdAt: 0,
  version: 1,
});

// The service marks Bolt and Washer low; Hinge sits under its minimum too, but the service does not count it.
const ITEMS = [
  item("ITM-WASHER01", "Washer", 3, 5, true),
  item("ITM-BOLT0001", "Bolt", 1, 4, true),
  item("ITM-HINGE001", "Hinge", 2, 10, false),
  item("ITM-NAIL0001", "Nail", 50, 10, false),
];

const serve = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(url.endsWith("inventory.listInventoryItems") ? ITEMS : url.endsWith("settings.getSettings") ? { currency: "EUR" } : []),
    ),
  );

/** The page head's actions, where the app shell shows them. */
const PageHead = () => <header aria-label="Page head">{usePageActions()}</header>;

const renderPage = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <PageActionsProvider>
        <MemoryRouter>
          <PageHead />
          <InventoryPage />
        </MemoryRouter>
      </PageActionsProvider>
    </QueryClientProvider>,
  );

afterEach(() => queryClient.clear());

describe("the Inventory page's low stock", () => {
  it("counts and lists the items the service marks low, the emptiest first, and offers to replenish them", async () => {
    serve();
    renderPage();

    const tile = await screen.findByRole("button", { name: "Low stock" });
    await waitFor(() => expect(tile).toHaveAccessibleDescription(/^2\b/));
    expect(tile).toHaveAccessibleDescription(/Bolt.*1 \(min 4\).*Washer.*3 \(min 5\)/);
    expect(tile).not.toHaveAccessibleDescription(/Hinge/);
    expect(within(screen.getByRole("banner", { name: "Page head" })).getByRole("button", { name: "Replenish (2)" })).toBeInTheDocument();
  });

  it("opens the items filtered to those the service marks low", async () => {
    const user = userEvent.setup();
    serve();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Low stock" }));

    await waitFor(() => expect(screen.queryByRole("row", { name: /Nail/ })).not.toBeInTheDocument());
    expect(screen.getByRole("row", { name: /Bolt/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Washer/ })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: /Hinge/ })).not.toBeInTheDocument();
  });
});
