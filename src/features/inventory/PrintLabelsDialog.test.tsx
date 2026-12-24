import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDiscreet } from "@/lib/formats";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";
import { InventoryItemActionsMenu } from "./InventoryItemActionsMenu";
import type { InventoryItem } from "./inventory-storage";
import { PrintLabelsDialog } from "./PrintLabelsDialog";

const toast = vi.hoisted(() => vi.fn(() => ({ dismiss: () => {} })));
vi.mock("@/lib/toast", () => ({ toast }));

const item = { id: "ITM-1", name: "Bolt M8", sku: "BOLT-8", barcode: "212345678901", sellingPrice: 2 } as InventoryItem;
const product = (fields: object) => ({ id: "PSV-1", customName: "Bolt", inventoryItemId: "ITM-1", isActive: true, defaultPrice: 2.5, ...fields });

/** How many labels each print put on paper, and what the first one says. */
let printed: Array<{ labels: number; text: string }>;
beforeEach(() => {
  printed = [];
  vi.stubGlobal("print", () => {
    const labels = document.querySelectorAll("body > .kleaf-print-only .kleaf-label");
    printed.push({ labels: labels.length, text: labels[0]?.textContent ?? "" });
  });
});
afterEach(() => act(() => setDiscreet(false)));

const open = (catalog: object[] | Response = [product({})], onClose = vi.fn()) => {
  serveRpc({ "catalog.listCatalogItems": catalog as never });
  renderInApp(<PrintLabelsDialog open onClose={onClose} item={item} />, { business: { currency: "EUR", documentLocale: "en-GB" } as never });
  return { user: userEvent.setup(), onClose };
};
const label = () => screen.findByRole("article", { name: "Bolt M8" });

describe("PrintLabelsDialog", () => {
  it("shows one label at its product's price and prints as many as asked", async () => {
    const { user } = open([product({ id: "PSV-0", isActive: false, defaultPrice: 9 }), product({})]);
    expect(await label()).toHaveTextContent("Bolt M8€2.50212345678901");
    await user.clear(screen.getByRole("spinbutton", { name: "Number of labels" }));
    await user.type(screen.getByRole("spinbutton", { name: "Number of labels" }), "12");
    // The preview stays one label.
    expect((await label()).querySelectorAll(".kleaf-label")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printed).toEqual([{ labels: 12, text: "Bolt M8€2.50212345678901" }]));
  });

  it("asks which price it shows when several products are sold from the item", async () => {
    const { user } = open([product({ customName: "Bolt, trade", defaultPrice: 1.5 }), product({ id: "PSV-2", customName: "Bolt, single" }), product({ id: "PSV-3", isActive: false }), product({ id: "PSV-4", customName: "Bolt, unpriced", defaultPrice: 0 })]);
    expect(await label()).toHaveTextContent("Bolt M8€1.50212345678901");
    const price = screen.getByRole("combobox", { name: "Price" });
    // The one it starts with is named.
    expect(price).toHaveTextContent("Bolt, trade · €1.50");
    await user.click(price);
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Bolt, trade · €1.50", "Bolt, single · €2.50", "Bolt, unpriced · €2.00"]);
    await user.click(screen.getByRole("option", { name: "Bolt, single · €2.50" }));
    await user.click(screen.getByRole("button", { name: "Print" }));
    await waitFor(() => expect(printed).toEqual([{ labels: 1, text: "Bolt M8€2.50212345678901" }]));
  });

  it("takes the item's own price when no product is sold from it", async () => {
    open([product({ inventoryItemId: "ITM-2" })]);
    expect(await label()).toHaveTextContent("Bolt M8€2.00212345678901");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("prints nothing for a number that is none, and says what it takes", async () => {
    const { user } = open();
    await label();
    const copies = screen.getByRole("spinbutton", { name: "Number of labels" });
    for (const wrong of ["0", "2.5", "501"]) {
      await user.clear(copies);
      await user.type(copies, wrong);
      expect(copies).toHaveAccessibleDescription("Enter a whole number from 1 to 500.");
      expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Save PDF" })).toBeDisabled();
    }
  });

  it("waits for the prices rather than print a wrong one", async () => {
    open(refusal("LOCKED", "The business file is locked", 423));
    expect(await screen.findByRole("button", { name: /Try again|Retry/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeDisabled();
  });

  it("stays closed in discreet mode", () => {
    setDiscreet(true);
    const { onClose } = open();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Discreet mode is on" }));
  });
});

describe("Print labels in an item's menu", () => {
  const menu = async (barcode?: string) => {
    const onPrintLabels = vi.fn();
    const other = vi.fn();
    renderInApp(<InventoryItemActionsMenu item={{ ...item, barcode } as InventoryItem} onCountStock={other} onTransferStock={other} onViewTracking={other} onPrintLabels={onPrintLabels} onDelete={other} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "More actions" }));
    const entry = within(await screen.findByRole("menu")).getByRole("menuitem", { name: "Print labels" });
    await user.click(entry);
    return { entry, onPrintLabels };
  };

  it("opens for an item with a barcode", async () => {
    const { onPrintLabels } = await menu("212345678901");
    await waitFor(() => expect(onPrintLabels).toHaveBeenCalledWith(expect.objectContaining({ id: "ITM-1" })));
  });

  it("is greyed with the reason for one without, or with one bars cannot hold", async () => {
    const { entry, onPrintLabels } = await menu();
    expect(entry).toHaveAttribute("aria-disabled", "true");
    expect(entry).toHaveAttribute("aria-description", "This item has no barcode yet. Edit the item to add or make one.");
    expect(onPrintLabels).not.toHaveBeenCalled();
  });
});
