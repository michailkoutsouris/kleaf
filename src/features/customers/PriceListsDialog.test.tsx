import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { PriceListsDialog } from "./PriceListsDialog";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const RETAIL = { id: "PLS-RETAIL01", name: "Retail", adjustmentPercent: 0, pricesIncludeTax: true, notes: null, items: [] as unknown[], createdAt: 0, updatedAt: null };

/**
 * The local service: a business whose prices exclude tax (unless
 * `pricesIncludeTax`), its price lists and catalog, and a save that echoes what
 * it was sent. Returns what the dialog saved.
 */
function serve(lists: unknown[] = [RETAIL], catalog: unknown[] = [], pricesIncludeTax = false) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const name = url.replace("/api/rpc/", "");
    if (name === "settings.getSettings") return Response.json({ currency: "EUR", pricesIncludeTax });
    if (name === "priceLists.listPriceLists") return Response.json(lists);
    if (name === "catalog.listCatalogItems") return Response.json(catalog);
    if (name === "priceLists.upsertPriceList") return Response.json({ ...RETAIL, ...JSON.parse(String(init?.body)) });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.calls.filter(([url]) => url === "/api/rpc/priceLists.upsertPriceList").map(([, init]) => JSON.parse(String(init?.body)));
}

/** The dialog, once its price lists have loaded. */
async function renderDialog(onClose = () => undefined) {
  render(
    <QueryClientProvider client={queryClient}>
      <PriceListsDialog open onClose={onClose} />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Edit price list" });
}

afterEach(() => queryClient.clear());

describe("The price-list dialog's tax-included switch", () => {
  it("starts a new list from the business default and saves the owner's choice", async () => {
    const user = userEvent.setup();
    const saved = serve([RETAIL], [], true);
    await renderDialog();

    await user.click(screen.getByRole("button", { name: "New price list" }));
    await user.type(screen.getByLabelText(/^Name/), "Wholesale");
    const switchControl = screen.getByRole("switch", { name: "Prices include tax" });
    expect(switchControl).toBeChecked();
    await user.click(switchControl);
    await user.click(screen.getByRole("button", { name: "Create price list" }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ name: "Wholesale", pricesIncludeTax: false })]));
  });

  it("shows an edited list's own setting and saves a change", async () => {
    const user = userEvent.setup();
    const saved = serve();
    await renderDialog();

    expect(screen.getByText(/Tax included/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit price list" }));
    const switchControl = screen.getByRole("switch", { name: "Prices include tax" });
    expect(switchControl).toBeChecked();
    await user.click(switchControl);
    await user.click(screen.getByRole("button", { name: "Update price list" }));

    await waitFor(() =>
      expect(saved()).toEqual([expect.objectContaining({ id: "PLS-RETAIL01", name: "Retail", pricesIncludeTax: false })]),
    );
  });
});

describe("The price-list editor", () => {
  it("steps back to the lists on Escape instead of closing the dialog", async () => {
    const user = userEvent.setup();
    serve();
    const onClose = vi.fn();
    await renderDialog(onClose);

    await user.click(screen.getByRole("button", { name: "New price list" }));
    await user.keyboard("{Escape}");

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Price lists" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("The price-list tiers", () => {
  it("lists each tier as a line with labelled fields and saves an edit", async () => {
    const saved = serve(
      [{ ...RETAIL, items: [{ catalogItemId: "PSV-SOAP0001", minQuantity: 10, unitPrice: 2 }] }],
      [{ id: "PSV-SOAP0001", customName: "Soap", defaultPrice: 3 }],
    );
    const user = userEvent.setup();
    await renderDialog();

    await user.click(screen.getByRole("button", { name: "Edit price list" }));
    const tier = screen.getByRole("listitem");
    const from = within(tier).getByLabelText("From quantity");
    expect(from).toHaveValue(10);
    await user.clear(from);
    await user.type(from, "20");
    await user.click(screen.getByRole("button", { name: "Update price list" }));

    await waitFor(() =>
      expect(saved()).toEqual([expect.objectContaining({ items: [{ catalogItemId: "PSV-SOAP0001", minQuantity: 20, unitPrice: 2 }] })]),
    );
  });
});
