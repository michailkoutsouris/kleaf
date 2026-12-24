import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { appWrapper } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";
import InventoryItemDialog from "./InventoryItemDialog";
import type { InventoryItemDetail } from "./inventory-storage";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toast(...args) }));

const supplierFixture = {
  id: "SUP-AAAA1111",
  version: 1,
  name: "Acme Supplies",
  supplierType: "wholesaler",
  paymentTerms: "net_30",
  paymentMethod: "bank_transfer",
  currency: "EUR",
} as InventorySupplier;

const itemFixture = {
  id: "ITM-AAAA1111",
  version: 1,
  sku: "SKU-1",
  name: "Olive Oil",
  categoryId: "CTG-AAAA1111",
  categoryName: "Pantry",
  unit: "pcs",
  costPrice: 10,
  sellingPrice: 16,
  currentStock: 5,
  minimumStock: 1,
  reorderQuantity: 2,
  primarySupplierId: "SUP-AAAA1111",
  primarySupplierName: "Acme Supplies",
  status: "active",
  trackStock: true,
  allowNegativeStock: false,
  suppliers: [
    {
      id: "IAS-AAAA1111",
      supplierId: "SUP-AAAA1111",
      supplierName: "Acme Supplies",
      isPrimary: true,
    },
  ],
} as InventoryItemDetail;

/**
 * The local service: the business's tax groups, its suppliers, the item's full
 * record, and a save that echoes what it was sent. Returns what the dialog saved.
 */
function serve(item: InventoryItemDetail | null, suppliers: InventorySupplier[] = [supplierFixture], settings: RpcFixture<"settings.getSettings"> = {}) {
  const service = serveRpc({
    "settings.getSettings": {
      currency: "EUR",
      taxCodes: [],
      taxGroups: [
        { id: "vat-24", label: { en: "VAT 24%" }, codes: [] },
        { id: "vat-13", label: { en: "VAT 13%" }, codes: [] },
      ],
      defaultTaxGroup: "vat-24",
      ...settings,
    },
    "suppliers.listSuppliers": suppliers,
    "inventory.listInventoryCategories": [{ id: "CTG-AAAA1111", name: "Pantry", sortOrder: 0 }],
    "inventory.getInventoryItem": item as never,
    "inventory.upsertInventoryItem": (args) => ({ ...item, ...args }) as never,
  });
  return () => service.sent("inventory.upsertInventoryItem");
}

const wrapper = appWrapper();

describe("InventoryItemDialog", () => {
  // Regression: the stock read when the dialog opened was sent back, and refused once a sale had moved it.
  it("sends no stock with an edit", async () => {
    const saved = serve(itemFixture);
    render(<InventoryItemDialog open onClose={vi.fn()} onSaved={vi.fn()} item={itemFixture} />, { wrapper });
    fireEvent.change(await screen.findByLabelText(/^Item name/), { target: { value: "Olive oil 1 l" } });
    fireEvent.click(screen.getByRole("button", { name: /save|update/i }));
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toMatchObject({ name: "Olive oil 1 l" });
    expect(saved()[0].currentStock).toBeUndefined();
  });

  // Regression: a scanner ends the code with Enter, which saved the item.
  it("takes a barcode scanned into its field without saving the item", async () => {
    const saved = serve(itemFixture);
    render(<InventoryItemDialog open onClose={vi.fn()} item={itemFixture} />, { wrapper });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    const user = userEvent.setup();
    await user.type(screen.getByRole("textbox", { name: "Barcode" }), "5201234567890{Enter}");
    expect(saved()).toEqual([]);
    // Enter still saves from another field, now with the barcode.
    await user.type(screen.getByRole("textbox", { name: /^Item name/ }), "{Enter}");
    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ barcode: "5201234567890" })]));
  });

  it("makes a barcode of its own for an item without one, and never over one it has", async () => {
    const saved = serve(itemFixture);
    render(<InventoryItemDialog open onClose={vi.fn()} item={itemFixture} />, { wrapper });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    const user = userEvent.setup();
    const make = screen.getByRole("button", { name: "Make a barcode" });
    // An icon with its name as the tooltip: words would leave the field too narrow to read.
    expect(make).toHaveTextContent("");
    expect(make).toHaveAttribute("data-tip", "Make a barcode");
    await user.click(make);
    const field = screen.getByRole("textbox", { name: "Barcode" });
    expect(field).toHaveDisplayValue(/^2\d{11}$/);
    expect(field).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Make a barcode" })).not.toBeInTheDocument();
    // Nothing is saved until the person saves the item.
    expect(saved()).toEqual([]);
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ barcode: (field as HTMLInputElement).value })]));
  });

  it("preserves public string ids when saving", async () => {
    const saved = serve(itemFixture);

    render(
      <InventoryItemDialog
        open
        onClose={vi.fn()}
        item={itemFixture}
        onSaved={vi.fn()}
      />,
      { wrapper },
    );

    expect(await screen.findByDisplayValue("SKU-1")).toBeInTheDocument();
    // The supplier list has loaded, so the save keeps the item's supplier.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(saved()[0]).toEqual(
      expect.objectContaining({
        categoryId: "CTG-AAAA1111",
        primarySupplierId: "SUP-AAAA1111",
        suppliers: [
          expect.objectContaining({
            supplierId: "SUP-AAAA1111",
          }),
        ],
      }),
    );
  });

  it("keeps the item's serial or lot tracking, warranty and tax group when saving it", async () => {
    const tracked: InventoryItemDetail = { ...itemFixture, trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" };
    const saved = serve(tracked);

    render(<InventoryItemDialog open onClose={vi.fn()} item={tracked} onSaved={vi.fn()} />, { wrapper });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toEqual([expect.objectContaining({ trackingMode: "serial", warrantyMonths: 24, taxGroupId: "vat-13" })]));
  });

  it("shows a preferred supplier that has no link of its own as one, and saves a reorder quantity of 0 as 0", async () => {
    // As an agent saves it: the item names its supplier, with no link row.
    const named: InventoryItemDetail = { ...itemFixture, reorderQuantity: 0, suppliers: [] };
    const saved = serve(named);

    render(<InventoryItemDialog open onClose={vi.fn()} item={named} onSaved={vi.fn()} />, { wrapper });
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toEqual([
      expect.objectContaining({ reorderQuantity: 0, primarySupplierId: "SUP-AAAA1111", suppliers: [expect.objectContaining({ supplierId: "SUP-AAAA1111", isPrimary: true })] }),
    ]));
  });

  it("keeps a preferred supplier that is not among the item's links, beside the ones that are", async () => {
    const other = { ...supplierFixture, id: "SUP-BBBB2222", publicId: "SUP-BBBB2222", name: "Bolts & Co" };
    const named: InventoryItemDetail = { ...itemFixture, suppliers: [{ id: "IAS-BBBB2222", supplierId: other.id, supplierName: other.name, isPrimary: false }] as InventoryItemDetail["suppliers"] };
    const saved = serve(named, [supplierFixture, other]);

    render(<InventoryItemDialog open onClose={vi.fn()} item={named} onSaved={vi.fn()} />, { wrapper });
    await waitFor(() => expect(screen.getAllByRole("combobox", { name: "Supplier" })).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(saved()).toEqual([
      expect.objectContaining({
        primarySupplierId: "SUP-AAAA1111",
        suppliers: [expect.objectContaining({ supplierId: "SUP-AAAA1111", isPrimary: true }), expect.objectContaining({ supplierId: other.id, isPrimary: false })],
      }),
    ]));
  });

  it("opens an item with the saved values of every section on one page", async () => {
    serve(itemFixture);

    render(<InventoryItemDialog open onClose={vi.fn()} item={itemFixture} onSaved={vi.fn()} />, { wrapper });

    // No tabs: pricing, stock and suppliers are all there, filled in.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    // The item's own cost comes first; the supplier link below has one too.
    await waitFor(() => expect(screen.getAllByLabelText(/Unit cost/)[0]).toHaveValue(10));
    expect(screen.getByLabelText(/Selling price/)).toHaveValue(16);
    expect(screen.getByLabelText("Minimum stock")).toHaveValue(1);
    expect(screen.getByLabelText("Reorder quantity")).toHaveValue(2);
    // Options that load after the dialog opens still show the saved choice.
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Supplier" })).toHaveTextContent("Acme Supplies"));
  });

  it("works out the margin without tax, on the basis each price is typed on", async () => {
    const vat = { id: "vat", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false } as const;
    const setup = { taxCodes: [vat], taxGroups: [{ id: "vat", label: vat.label, codes: ["vat"] }], defaultTaxGroup: "vat", pricesIncludeTax: true };
    const priced = { ...itemFixture, costPrice: 5, sellingPrice: 12.4 };
    const margin = () => screen.getByText(/Profit per unit, without tax/);

    // 12.40 with tax is 10 without: 5 of it is the cost.
    serve(priced, [supplierFixture], { ...setup, procurement: { costsIncludeTax: false } });
    const { unmount } = render(<InventoryItemDialog open onClose={vi.fn()} item={priced} onSaved={vi.fn()} />, { wrapper: appWrapper({ currency: "EUR" }) });
    await waitFor(() => expect(margin()).toHaveTextContent("Profit margin: 50.0% · Profit per unit, without tax: €5.00"));
    unmount();
    queryClient.clear();

    // A cost of cents keeps its places: 0.03 with tax is 0.0242, not 0.02.
    const washer = { ...itemFixture, costPrice: 0.03, sellingPrice: 0.06 };
    serve(washer, [supplierFixture], { ...setup, procurement: { costsIncludeTax: true } });
    render(<InventoryItemDialog open onClose={vi.fn()} item={washer} onSaved={vi.fn()} />, { wrapper: appWrapper({ currency: "EUR" }) });
    await waitFor(() => expect(margin()).toHaveTextContent("Profit margin: 50.0%"));
  });

  it("says under each field what a new item still needs, and saves nothing", async () => {
    const saved = serve(null, []);

    render(<InventoryItemDialog open onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));

    expect(await screen.findByText("SKU is required")).toBeInTheDocument();
    expect(screen.getByText("Item name is required")).toBeInTheDocument();
    // An emptied cost price is refused, as the form refused it: it is never read as zero.
    fireEvent.change(screen.getByLabelText(/Unit cost/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /add item/i }));
    expect(screen.getByText("Cost price is required")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: /SKU/ })).toHaveFocus();
    expect(saved()).toEqual([]);
    expect(toast).not.toHaveBeenCalled();

    // Correcting a field clears its message.
    fireEvent.change(screen.getByRole("textbox", { name: /SKU/ }), { target: { value: "bolt-8" } });
    expect(screen.queryByText("SKU is required")).not.toBeInTheDocument();
  });
});
