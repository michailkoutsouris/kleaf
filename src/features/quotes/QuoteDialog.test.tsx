import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QuoteDialog } from "./QuoteDialog";
import type { QuoteRecord } from "./quotes-storage";
import { queryClient, refreshAfterChange, rpcQueryKey } from "@/lib/query-client";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc, type RpcFixture } from "@/test/service";

type FullQuote = NonNullable<RpcFixture<"quotes.getQuote">>;

const quoteAt = (version: number, quantity: number): FullQuote => ({
  id: "QUO-1",
  version,
  status: "draft",
  customerId: "CUS-1",
  currency: "EUR",
  language: "en",
  notes: "Agreed on the phone",
  items: [{ id: "QUI-1", catalogItemId: "PSV-1", name: "Oil change, van", quantity, unitPrice: 33, discountAmount: 0, taxGroupId: null, notes: "5W-30" }],
});

let held: FullQuote;
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  held = quoteAt(2, 7);
  service = serveRpc({
    "customers.listCustomers": [{ id: "CUS-1", publicId: "CUS-1", fullName: "Maria" }],
    "catalog.listCatalogItems": [{ id: "PSV-1", customName: "Oil change", defaultPrice: 40, itemType: "service", isActive: true }],
    // The customer's price list asks more than what was agreed on the quote.
    "priceLists.getResolvedPrices": ({ lines }) => ({
      prices: (lines ?? []).map(({ catalogItemId, quantity }) => ({ catalogItemId: catalogItemId ?? undefined, quantity, unitPrice: 36, source: "tier", pricesIncludeTax: true })),
    }),
    "quotes.getQuote": () => held,
    "quotes.upsertQuote": () => held as never,
  });
});

const openQuote = async () => {
  // What an earlier view of the quote left behind, since outdated by a change elsewhere.
  queryClient.setQueryData(rpcQueryKey("quotes.getQuote", { id: "QUO-1" }), quoteAt(1, 1));
  refreshAfterChange("records");
  renderInApp(<QuoteDialog open onClose={vi.fn()} quote={quoteAt(1, 1) as QuoteRecord} />, { business: { currency: "EUR" } });
  return screen.findByLabelText(/^Quantity/, { selector: "input" });
};

describe("editing a quote", () => {
  it("fills from the quote as it is now and saves at that version", async () => {
    const user = userEvent.setup();
    expect(await openQuote()).toHaveValue(7);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await expect(service.firstSent("quotes.upsertQuote")).resolves.toMatchObject({ id: "QUO-1", expectedVersion: 2, notes: "Agreed on the phone", items: [{ quantity: 7 }] });
  });

  it("keeps what a line is called and its note, which the form does not show", async () => {
    const user = userEvent.setup();
    await openQuote();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await expect(service.firstSent("quotes.upsertQuote")).resolves.toMatchObject({ items: [{ name: "Oil change, van", notes: "5W-30" }] });
  });

  it("keeps an agreed price while its quantity stays, and asks for the customer's price at a new one", async () => {
    const user = userEvent.setup();
    const quantity = await openQuote();
    const price = screen.getByLabelText(/^Unit price/, { selector: "input" });
    const lookups = () => service.sent("priceLists.getResolvedPrices").length;
    const before = lookups();

    await user.click(quantity);
    await user.tab();
    expect(lookups()).toBe(before);
    expect(price).toHaveValue(33);

    await user.clear(quantity);
    await user.type(quantity, "8");
    await user.tab();
    await waitFor(() => expect(price).toHaveValue(36));
  });

  it("offers a retry when the quote cannot be read", async () => {
    const user = userEvent.setup();
    service.answer({ "quotes.getQuote": refusal("INTERNAL_ERROR", "Something went wrong.", 500) });
    renderInApp(<QuoteDialog open onClose={vi.fn()} quote={quoteAt(1, 1) as QuoteRecord} />, { business: { currency: "EUR" } });
    const retry = await screen.findByRole("button", { name: /try again/i });
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    service.answer({ "quotes.getQuote": () => held });
    await user.click(retry);
    expect(await screen.findByLabelText(/^Quantity/, { selector: "input" })).toHaveValue(7);
  });
});
