import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setDiscreet } from "@/lib/formats";
import { renderPage } from "@/test/render";
import { refusal, serveRpc, type RpcAnswers } from "@/test/service";
import type { InventoryItem } from "./inventory-storage";
import InventoryItemsTable from "./InventoryItemsTable";

const toast = vi.hoisted(() => vi.fn(() => ({ dismiss: () => {} })));
vi.mock("@/lib/toast", () => ({ toast }));
afterEach(() => act(() => setDiscreet(false)));

/** 25 items on two pages, the last five in Filters; Item 03 has no selling price. */
const ITEMS = Array.from({ length: 25 }, (_, index) => ({
  id: `ITM-${index}`,
  version: index + 1,
  sku: `SKU-${index}`,
  name: `Item ${String(index).padStart(2, "0")}`,
  unit: "pcs",
  costPrice: 1,
  sellingPrice: index === 3 ? undefined : 0.6 + index,
  currentStock: 5,
  minimumStock: 0,
  status: "active",
  categoryId: index >= 20 ? "CAT-FILTERS" : undefined,
  categoryName: index >= 20 ? "Filters" : undefined,
})) as unknown as InventoryItem[];
const CATEGORIES = [{ id: "CAT-FILTERS", name: "Filters", sortOrder: 0 }, { id: "CAT-OIL", name: "Oil", sortOrder: 1 }] as never[];

const open = (answers: RpcAnswers = {}) => {
  const service = serveRpc({
    "inventory.listInventoryCategories": CATEGORIES,
    "inventory.updateInventoryItems": (args) => ({ changed: args.items.length }),
    ...answers,
  });
  const never = vi.fn();
  renderPage(
    <InventoryItemsTable
      items={ITEMS}
      categories={CATEGORIES}
      onEdit={never}
      onAdjustStock={never}
      onCountStock={never}
      onTransferStock={never}
      onViewTracking={never}
      onPrintLabels={never}
    />,
    { business: { currency: "EUR" } },
  );
  const user = userEvent.setup();
  return { user, service, never };
};

const pick = async (user: ReturnType<typeof userEvent.setup>, combobox: string, option: string) => {
  await user.click(within(screen.getByRole("dialog", { name: "Change selected items" })).getByRole("combobox", { name: combobox }));
  await user.click(await screen.findByRole("option", { name: option }));
};
const dialog = () => within(screen.getByRole("dialog", { name: "Change selected items" }));

describe("changing the ticked items", () => {
  it("takes every row the filters leave, on every page, and none a filter hides", async () => {
    const { user, service, never } = open();
    expect(screen.queryByRole("button", { name: /selected$/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByRole("button", { name: "Change 25 selected" })).toBeInTheDocument();
    // A tick is not a click on the row.
    expect(never).not.toHaveBeenCalled();

    // Filtered to one category, the other twenty stay ticked and are left alone.
    await user.click(within(screen.getByRole("toolbar")).getByRole("button", { name: "Category" }));
    await user.click(await screen.findByRole("option", { name: "Filters" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("checkbox", { name: "Select Item 24" }));
    expect(screen.getByRole("checkbox", { name: "Select all" })).toHaveAttribute("aria-checked", "mixed");
    await user.click(screen.getByRole("button", { name: "Change 4 selected" }));
    await pick(user, "Status", "Inactive");
    await user.click(dialog().getByRole("button", { name: "Save changes" }));

    const sent = await service.firstSent("inventory.updateInventoryItems");
    expect(sent.items).toEqual([20, 21, 22, 23].map((index) => ({ id: `ITM-${index}`, expectedVersion: index + 1 })));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Changes saved", description: "Items changed: 4. You can undo this from History." }));
    // Saved: nothing is ticked any more, and the focus is on what ticks the rows, as the button it came from is gone.
    expect(screen.queryByRole("button", { name: /selected$/ })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Select all" })).toHaveFocus());
  });

  it("shows how many items change and the first prices, old and new, and sends only what was picked", async () => {
    const { user, service } = open();
    await user.click(screen.getByRole("checkbox", { name: "Select all" }));
    await user.click(screen.getByRole("button", { name: "Change 25 selected" }));
    const save = () => dialog().getByRole("button", { name: "Save changes" });
    expect(dialog().getByRole("status")).toHaveTextContent("Items that change: 0 of 25");
    expect(save()).toBeDisabled();

    await pick(user, "Price", "Selling price");
    expect(dialog().getByText("A product sold from one of these items keeps its own price.")).toBeInTheDocument();
    await user.type(dialog().getByRole("spinbutton", { name: "Percent" }), "2.5");
    // Item 03 has no price to raise.
    expect(dialog().getByRole("status")).toHaveTextContent("Items that change: 24 of 25");
    expect(dialog().getByText("An item without this price stays without one.")).toBeInTheDocument();
    const rows = within(dialog().getByRole("list", { name: "New prices" })).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual(["Item 00€0.60→€0.62", "Item 01€1.60→€1.64", "Item 02€2.60→€2.67", "Item 04€4.60→€4.72", "Item 05€5.60→€5.74", "and 19 more"]);

    await user.click(save());
    const { clientMutationId, ...sent } = await service.firstSent("inventory.updateInventoryItems");
    expect(clientMutationId).toEqual(expect.any(String));
    expect(sent).toEqual({ items: expect.any(Array), set: {}, price: { field: "sellingPrice", percent: 2.5 } });
    expect(sent.items).toHaveLength(24);
  });

  it("sets a price to an amount, and saves no price picked without a figure or out of bounds", async () => {
    const { user, service } = open();
    await user.click(screen.getByRole("checkbox", { name: "Select Item 03" }));
    await user.click(screen.getByRole("button", { name: "Change 1 selected" }));
    await pick(user, "Category", "Oil");
    await pick(user, "Price", "Selling price");
    const save = dialog().getByRole("button", { name: "Save changes" });
    // The category alone would change, but the price asked for has no figure yet.
    expect(dialog().getByRole("status")).toHaveTextContent("Items that change: 1 of 1");
    expect(save).toBeDisabled();
    const percent = dialog().getByRole("spinbutton", { name: "Percent" });
    await user.type(percent, "-101");
    expect(percent).toHaveAccessibleDescription("Enter a number from -100 to 1,000.");
    expect(save).toBeDisabled();

    await pick(user, "How it changes", "To an amount");
    await user.type(dialog().getByRole("spinbutton", { name: "New price" }), "4.5");
    expect(within(dialog().getByRole("list", { name: "New prices" })).getByRole("listitem")).toHaveTextContent("Item 03—→€4.50");
    await user.click(save);
    expect(await service.firstSent("inventory.updateInventoryItems")).toMatchObject({
      items: [{ id: "ITM-3", expectedVersion: 4 }],
      set: { categoryId: "CAT-OIL" },
      price: { field: "sellingPrice", amount: 4.5 },
    });
  });

  it("keeps the dialog and the ticks when the service refuses, and says why", async () => {
    const { user } = open({ "inventory.updateInventoryItems": refusal("HTTP_ERROR", "Amount too large") });
    await user.click(screen.getByRole("checkbox", { name: "Select Item 00" }));
    await user.click(screen.getByRole("button", { name: "Change 1 selected" }));
    await pick(user, "Status", "Inactive");
    await user.click(dialog().getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't change the items", description: "Amount too large", variant: "destructive" })));
    expect(dialog().getByRole("button", { name: "Save changes" })).toBeEnabled();
    expect(dialog().getByRole("combobox", { name: "Status" })).toHaveTextContent("Inactive");
  });

  it("stays closed in discreet mode", async () => {
    const { user } = open();
    await user.click(screen.getByRole("checkbox", { name: "Select Item 00" }));
    act(() => setDiscreet(true));
    await user.click(screen.getByRole("button", { name: "Change 1 selected" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Discreet mode is on" }));
  });
});
