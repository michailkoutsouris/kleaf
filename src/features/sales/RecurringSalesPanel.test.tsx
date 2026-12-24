import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { RecurringSalesPanel } from "./RecurringSalesPanel";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcFixture } from "@/test/service";

const contract: RpcFixture<"recurringSales.upsertRecurringSale"> = {
  id: "RSL-AAAA1111",
  customerId: "CUS-AAAA1111",
  customerName: "Maria Buyer",
  items: [{ catalogItemId: "PSV-AAAA1111", name: "Hosting", quantity: 2, unitPrice: 80, pricesIncludeTax: true, discountAmount: 0, taxGroupId: null, notes: null }],
  amount: 160,
  currency: "USD",
  paymentMethod: "transfer",
  recurrence: { frequency: "monthly", interval: 1 },
  nextDueDate: "2020-01-31",
  isActive: true,
  version: 4,
};

const serve = (rows: RpcFixture<"recurringSales.listRecurringSales">, answers: Parameters<typeof serveRpc>[0] = {}) =>
  serveRpc({
    "recurringSales.listRecurringSales": rows,
    "recurringSales.upsertRecurringSale": contract,
    "customers.listCustomers": [{ id: "CUS-AAAA1111", publicId: "CUS-AAAA1111", fullName: "Maria Buyer" }],
    // The catalog's price went up since: the contract keeps its own.
    "catalog.listCatalogItems": [{ id: "PSV-AAAA1111", customName: "Hosting", defaultPrice: 100, isActive: true, trackingMode: "serial", categoryCode: "", categoryLabel: "", unitLabel: "pcs" }],
    "priceLists.getResolvedPrices": { prices: [] },
    ...answers,
  });

describe("RecurringSalesPanel", () => {
  it("opens on a due one, and its button creates the next sale at the version it shows", async () => {
    const service = serve([contract], { "recurringSales.generateSale": { saleId: "SAL-AAAA1111", date: "2020-01-31" } });
    renderInApp(<RecurringSalesPanel />);
    const row = within((await screen.findByText("Maria Buyer")).closest("tr")!);
    expect(row.getByText("Hosting")).toBeInTheDocument();
    expect(row.getByText("Due now")).toBeInTheDocument();
    // In what it was agreed in, whatever the business prices in today.
    expect(row.getByText(/\$160[.,]00/)).toBeInTheDocument();
    await userEvent.setup().click(row.getByRole("button", { name: "Create sale" }));
    await waitFor(() => expect(service.sent("recurringSales.generateSale")).toEqual([expect.objectContaining({ id: "RSL-AAAA1111", expectedVersion: 4 })]));
  });

  it("keeps the row's button working after a refusal", async () => {
    const service = serve([contract], { "recurringSales.generateSale": refusal("HTTP_ERROR", "Not enough stock", 409) });
    renderInApp(<RecurringSalesPanel />);
    const button = await screen.findByRole("button", { name: "Create sale" });
    await userEvent.setup().click(button);
    await waitFor(() => expect(service.sent("recurringSales.generateSale")).toHaveLength(1));
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("adds one with its customer, lines, repeat and next date, and says nothing of a payment or of serials", async () => {
    const user = userEvent.setup();
    const service = serve([]);
    renderInApp(<RecurringSalesPanel />);
    await user.click(await screen.findByRole("button", { name: "Add recurring sale" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Add recurring sale" }));
    expect(dialog.queryByRole("combobox", { name: "Payment status" })).not.toBeInTheDocument();

    await user.click(await dialog.findByRole("combobox", { name: /Catalog item/ }));
    await user.click(await screen.findByRole("option", { name: /Hosting/ }));
    // It has serials, which are for a sale to choose.
    expect(dialog.queryByText(/oldest serials/)).not.toBeInTheDocument();
    const price = dialog.getByRole("spinbutton", { name: /Unit price/ });
    await user.clear(price);
    await user.type(price, "75");

    // Somebody has to owe what it makes.
    await user.click(dialog.getByRole("button", { name: "Add recurring sale" }));
    expect(await dialog.findByText("Customer is required")).toBeInTheDocument();
    expect(service.sent("recurringSales.upsertRecurringSale")).toEqual([]);

    await user.click(dialog.getByRole("combobox", { name: /Customer/ }));
    await user.click(await screen.findByRole("option", { name: /Maria Buyer/ }));
    expect(dialog.queryByText("Customer is required")).not.toBeInTheDocument();
    await user.click(dialog.getByRole("combobox", { name: "Repeats" }));
    await user.click(await screen.findByRole("option", { name: "Yearly" }));
    await user.click(dialog.getByRole("button", { name: "Add recurring sale" }));

    const sent = await service.firstSent("recurringSales.upsertRecurringSale");
    expect(sent).toMatchObject({
      customerId: "CUS-AAAA1111",
      items: [{ catalogItemId: "PSV-AAAA1111", quantity: 1, unitPrice: 75 }],
      paymentMethod: "cash",
      recurrence: { frequency: "yearly", interval: 1 },
      nextDueDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(sent).not.toHaveProperty("paymentStatus");
    expect(service.sent("customerSales.upsertCustomerSale")).toEqual([]);
  });

  it("opens a saved one with the price that was typed, and saves it on its version", async () => {
    const user = userEvent.setup();
    const service = serve([contract]);
    renderInApp(<RecurringSalesPanel />);
    await user.click(await screen.findByText("Maria Buyer"));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit recurring sale" }));
    expect(await dialog.findByRole("spinbutton", { name: /Unit price/ })).toHaveValue(80);
    await user.type(dialog.getByRole("textbox", { name: "Notes" }), "Contract 12");
    await user.click(dialog.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("recurringSales.upsertRecurringSale")).toMatchObject({
      id: "RSL-AAAA1111", expectedVersion: 4, customerId: "CUS-AAAA1111", nextDueDate: "2020-01-31", paymentMethod: "transfer", notes: "Contract 12",
      items: [{ catalogItemId: "PSV-AAAA1111", quantity: 2, unitPrice: 80, pricesIncludeTax: true }],
    });
  });

  it("adds no tax to a price agreed with it, though the customer's list is without, until the list's own price takes its place", async () => {
    const user = userEvent.setup();
    const service = serve([contract], {
      "settings.getSettings": {
        currency: "EUR", pricesIncludeTax: false, defaultTaxGroup: "vat",
        taxCodes: [{ id: "vat", label: { en: "VAT" }, rate: 10, kind: "standard", note: {}, applyOnTop: false }],
        taxGroups: [{ id: "vat", label: { en: "VAT" }, codes: ["vat"] }],
      },
      "priceLists.getResolvedPrices": { prices: [{ unitPrice: 70, source: "tier", pricesIncludeTax: false }] },
    });
    renderInApp(<RecurringSalesPanel />, { business: { currency: "EUR" } });
    await user.click(await screen.findByText("Maria Buyer"));
    const dialog = within(await screen.findByRole("dialog", { name: "Edit recurring sale" }));
    await dialog.findAllByText(/\$14[.,]55/);
    expect(dialog.getAllByText(/\$160[.,]00/).length).toBeGreaterThan(0);

    const quantity = dialog.getByRole("spinbutton", { name: /Quantity/ });
    await user.clear(quantity);
    await user.type(quantity, "10");
    await user.tab();
    await waitFor(() => expect(dialog.getByRole("spinbutton", { name: /Unit price/ })).toHaveValue(70));
    expect(dialog.getAllByText(/\$770[.,]00/).length).toBeGreaterThan(0);
    await user.click(dialog.getByRole("button", { name: "Save changes" }));
    const { items } = await service.firstSent("recurringSales.upsertRecurringSale");
    expect(items).toEqual([expect.objectContaining({ quantity: 10, unitPrice: 70 })]);
    expect(items[0]).not.toHaveProperty("pricesIncludeTax");
  });
});
