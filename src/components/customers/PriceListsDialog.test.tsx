import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PriceListsDialog } from "@/components/customers/PriceListsDialog";

const savePriceListMock = vi.hoisted(() => vi.fn());
const reads = vi.hoisted(() => ({
  "settings.getSettings": { pricesIncludeTax: false } as Record<string, unknown>,
  "priceLists.listPriceLists": [
    { id: "PLS-RETAIL01", name: "Retail", adjustmentPercent: 0, pricesIncludeTax: true, notes: null, items: [], createdAt: 0, updatedAt: null },
  ],
  "catalog.listCatalogItems": [],
}));

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (fnRef: unknown) => ({ data: reads[String(fnRef) as keyof typeof reads] }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/price-lists-storage", () => ({
  savePriceList: (...args: unknown[]) => savePriceListMock(...args),
  deletePriceList: vi.fn(),
}));

beforeEach(() => {
  savePriceListMock.mockReset().mockResolvedValue(undefined);
});

describe("The price-list dialog's tax-included switch", () => {
  it("starts a new list from the business default and saves the owner's choice", async () => {
    const user = userEvent.setup();
    render(<PriceListsDialog open onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "New price list" }));
    await user.type(screen.getByLabelText(/^Name/), "Wholesale");
    const switchControl = screen.getByRole("switch", { name: "Prices include tax" });
    expect(switchControl).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Create price list" }));

    expect(savePriceListMock).toHaveBeenCalledWith(expect.objectContaining({ name: "Wholesale", pricesIncludeTax: false }));
  });

  it("shows an edited list's own setting and saves a change", async () => {
    const user = userEvent.setup();
    render(<PriceListsDialog open onClose={() => undefined} />);

    expect(screen.getByText(/Tax included/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Edit price list" }));
    const switchControl = screen.getByRole("switch", { name: "Prices include tax" });
    expect(switchControl).toBeChecked();
    await user.click(switchControl);
    await user.click(screen.getByRole("button", { name: "Update price list" }));

    expect(savePriceListMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "PLS-RETAIL01", name: "Retail", pricesIncludeTax: false }),
    );
  });
});

describe("The price-list editor", () => {
  it("steps back to the lists on Escape instead of closing the dialog", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<PriceListsDialog open onClose={onClose} />);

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
    const lists = reads["priceLists.listPriceLists"];
    reads["priceLists.listPriceLists"] = [
      { ...lists[0], items: [{ catalogItemId: "PSV-SOAP0001", minQuantity: 10, unitPrice: 2 }] } as (typeof lists)[number],
    ];
    reads["catalog.listCatalogItems"] = [{ id: "PSV-SOAP0001", customName: "Soap", defaultPrice: 3 }] as never;
    const user = userEvent.setup();
    render(<PriceListsDialog open onClose={() => undefined} />);

    await user.click(screen.getByRole("button", { name: "Edit price list" }));
    const tier = screen.getByRole("listitem");
    const from = within(tier).getByLabelText("From quantity");
    expect(from).toHaveValue(10);
    await user.clear(from);
    await user.type(from, "20");
    await user.click(screen.getByRole("button", { name: "Update price list" }));

    expect(savePriceListMock).toHaveBeenCalledWith(
      expect.objectContaining({ items: [{ catalogItemId: "PSV-SOAP0001", minQuantity: 20, unitPrice: 2 }] }),
    );
    reads["priceLists.listPriceLists"] = lists;
    reads["catalog.listCatalogItems"] = [];
  });
});
