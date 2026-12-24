// Quotes with their lines, the draft → sent → accepted/declined lifecycle and
// conversion into a customer sale, on a fresh business file through the local
// service's dispatch.
import { describe, expect, it } from "vitest";

import { VAT_24_ON_TOP } from "./document-fixture";
import { call, mutate, freshBusinessFile, inspect, changeSettings, versionOf, addLocation } from "./helpers";

/**
 * A business file with a customer Acme and a Consulting service at 100 with
 * 24% VAT on top: its tax group (#45), the business default, on catalog
 * prices that exclude tax.
 */
async function quotesFile(setup?: { country?: string; profile?: boolean }) {
  const file = await freshBusinessFile({}, setup?.country ? { country: setup.country } : undefined);
  const { service } = file;
  await changeSettings(service, "settings.updateCountrySettings", VAT_24_ON_TOP);
  if (setup?.profile !== false) {
    await mutate(service, "businessProfile.saveBusinessProfile", {
      companyName: "Quotes Co",
      address: "Ermou 1",
      city: "Athens",
      postalCode: "10563",
      taxId: "094014201",
    });
  }
  await addLocation(service, "HQ", "warehouse");
  const customer = await mutate(service, "customers.upsertCustomer", {
    customerType: "business",
    fullName: "Acme",
    companyName: "Acme",
    email: "buy@acme.example",
    country: "GRC",
  });
  const consulting = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Consulting",
    defaultPrice: 100,
    unitLabel: "hour",
    itemType: "service",
    manualTemplate: { categoryCode: "62", categoryLabel: "IT", templateName: "Consulting" },
  });
  return { ...file, customer, consulting };
}

describe("a quote's sale", () => {
  it("keeps the quote's currency, and the sale is in History like a sale saved by hand", async () => {
    const { service, path, customer, consulting } = await quotesFile();
    const quote = await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      currency: "USD",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    const { saleId } = await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) });
    const [sale] = await call(service, "customerSales.listCustomerSales");
    expect(sale).toMatchObject({ id: saleId, currency: "USD" });
    const db = await inspect(path);
    expect(db.all("SELECT entity_id FROM activity_log WHERE entity_type = 'customer_sale' AND action = 'create'")).toEqual([{ entity_id: saleId }]);
  });
});

describe("a quoted catalog item", () => {
  it("cannot be deleted while an open quote lists it", async () => {
    const { service, customer, consulting } = await quotesFile();
    await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    const analysis = await call(service, "entities.deleteAnalyze", { entityType: "product_service", id: consulting.id });
    expect(analysis).toMatchObject({ manual: [{ key: "quote_lines", label: "Quote", kind: "manual", count: 1 }], canDelete: false, canCascade: false });
    await expect(mutate(service, "catalog.deleteCatalogItem", { id: consulting.id })).rejects.toMatchObject({ status: 409, code: "DELETE_BLOCKED" });
  });

  it("can be deleted once the quote that lists it is declined", async () => {
    const { service, customer, consulting } = await quotesFile();
    const quote = await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    await mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "declined" });
    const analysis = await call(service, "entities.deleteAnalyze", { entityType: "product_service", id: consulting.id });
    expect(analysis).toMatchObject({ manual: [], canDelete: true });
  });
});

describe("what a quote holds", () => {
  it("is at least one line of a quantity above zero, and expires on or after its issue date", async () => {
    const { service, customer, consulting } = await quotesFile();
    const quote = (extra: Record<string, unknown>) =>
      mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, issueDate: "2026-12-10", items: [{ catalogItemId: consulting.id, quantity: 1 }], ...extra });

    await expect(quote({ items: [] })).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "items" }] } });
    await expect(quote({ items: [{ catalogItemId: consulting.id, quantity: -2 }] })).rejects.toMatchObject({ code: "VALIDATION_ERROR", details: { fields: [{ field: "items[0].quantity" }] } });
    await expect(quote({ validUntil: "2026-12-09" })).rejects.toMatchObject({ status: 400, message: "A quote cannot expire before its issue date" });
    expect(await quote({ validUntil: "2026-12-10" })).toMatchObject({ status: "draft", validUntil: "2026-12-10" });
    expect(await call(service, "quotes.listQuotes")).toHaveLength(1);
  });
});

describe("a quote from draft to sale", () => {
  it.each([[true, 124], [false, 153.76]])("becomes a sale of the total quoted, though prices are typed the other way since (tax in the price: %s)", async (pricesIncludeTax, total) => {
    const { service, customer, consulting } = await quotesFile();
    const prices = (included: boolean) => changeSettings(service, "settings.updateCountrySettings", { pricesIncludeTax: included });
    await prices(pricesIncludeTax);
    const quote = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, issueDate: "2026-01-15", items: [{ catalogItemId: consulting.id, quantity: 2, unitPrice: 67, discountAmount: 10 }] });
    expect(quote.total).toBe(total);
    await prices(!pricesIncludeTax);
    const { sale } = await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: quote.version });
    expect(sale).toMatchObject({ amount: total, netAmount: pricesIncludeTax ? 100 : 124 });
  });

  it("drafts, edits, sends and converts a quote into one customer sale, then locks it", async () => {
    const { service, customer, consulting } = await quotesFile();

    // 2h at 100 plus 24% VAT is 248.
    const quote = await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      issueDate: "2026-12-01",
      validUntil: "2026-12-31",
      items: [{ catalogItemId: consulting.id, quantity: 2, unitPrice: 100 }],
      notes: "Q1 proposal",
    });
    expect(quote.id).toMatch(/^QUO-/);
    expect(quote.status).toBe("draft");
    expect([quote.subtotal, quote.vatAmount, quote.total]).toEqual([200, 48, 248]);
    expect(quote.items.map((i: any) => i.name)).toEqual(["Consulting"]);
    expect([quote.customerName, quote.customerEmail]).toEqual(["Acme", "buy@acme.example"]);

    // An edit replaces the lines and recomputes the totals: 248 + (50 − 10) × 1.24.
    const edited = await mutate(service, "quotes.upsertQuote", {
      id: quote.id,
      expectedVersion: await versionOf(service, "quotes.getQuote", quote.id),
      customerId: customer.publicId,
      items: [
        { catalogItemId: consulting.id, quantity: 2, unitPrice: 100 },
        { catalogItemId: consulting.id, quantity: 1, unitPrice: 50, discountAmount: 10 },
      ],
    });
    expect(edited.items).toHaveLength(2);
    expect(edited.total).toBe(297.6);

    expect((await mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "sent" })).status).toBe("sent");
    // Accepting goes through the conversion, never the status action.
    await expect(mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "accepted" })).rejects.toMatchObject({
      status: 409,
      message: "A quote becomes accepted only through its accept action",
    });

    const conversion = await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) });
    expect(conversion).toEqual({ quoteId: quote.id, saleId: expect.stringMatching(/^SAL-/), status: "accepted", sale: expect.objectContaining({ id: conversion.saleId, amount: 297.6 }) });
    const sales = await call(service, "customerSales.listCustomerSales");
    expect(sales).toEqual([
      // The sale has the quote's total (#45).
      expect.objectContaining({ id: conversion.saleId, customerId: customer.publicId, amount: 297.6, paymentStatus: "unpaid", sourceType: "quote", sourceId: quote.id }),
    ]);
    // The sale keeps its source, never words about it: the window words that,
    // and its document names the quote among its source details.
    expect(sales[0].notes).toBeUndefined();
    const invoice = await mutate(service, "invoices.createCustomerSaleInvoice", { id: conversion.saleId, draft: true, language: "en" });
    expect(invoice.sourceMetadata).toEqual([{ key: "saleId", value: conversion.saleId }, { key: "quoteId", value: quote.id }]);
    expect(await call(service, "quotes.getQuote", { id: quote.id })).toMatchObject({
      status: "accepted",
      acceptedSaleId: conversion.saleId,
    });

    // An accepted quote is locked.
    await expect(
      mutate(service, "quotes.upsertQuote", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 1 }] }),
    ).rejects.toMatchObject({ status: 409, message: "This record is closed and cannot be edited" });
    await expect(mutate(service, "quotes.deleteQuote", { id: quote.id })).rejects.toMatchObject({
      status: 409,
      message: "Accepted quotes cannot be deleted",
    });
  });

  it("lists live quotes and deletes a draft", async () => {
    const { service, customer, consulting } = await quotesFile();
    const keep = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] });
    const drop = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] });
    expect(await call(service, "quotes.listQuotes")).toHaveLength(2);

    expect(await mutate(service, "quotes.deleteQuote", { id: drop.id })).toEqual({ success: true });
    expect((await call(service, "quotes.listQuotes")).map((q: any) => [q.id, q.itemNames])).toEqual([[keep.id, ["Consulting"]]]);
    expect(await call(service, "quotes.getQuote", { id: drop.id })).toBeNull();
  });

  it("refuses a line whose catalog item is gone, as a sale does, instead of saving an unnamed line", async () => {
    const { service, customer } = await quotesFile();
    await expect(
      mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: "PRS-GONE0000", quantity: 1, unitPrice: 50 }] }),
    ).rejects.toThrow(/is not available/);
  });
});

/** A sent quote for 3 made-in-house Widgets, each taking 2 Steel out of the 100 in stock. */
async function widgetQuote() {
  const file = await quotesFile();
  const { service, customer } = file;
  const steel = await mutate(service, "inventory.upsertInventoryItem", { sku: "STEEL", name: "Steel", currentStock: 100 });
  const widget = await mutate(service, "catalog.upsertCatalogItem", {
    customName: "Widget",
    defaultPrice: 10,
    itemType: "product",
    isMadeInHouse: true,
    manualTemplate: { templateName: "Widget" },
  });
  await mutate(service, "productComponents.upsertProductComponent", { productId: widget.id, inventoryItemId: steel.id, quantityRequired: 2 });
  const quote = await mutate(service, "quotes.upsertQuote", {
    customerId: customer.publicId,
    items: [{ catalogItemId: widget.id, quantity: 3, unitPrice: 10 }],
  });
  await mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "sent" });
  const saleMovements = async () =>
    ((await call(service, "inventory.listStockMovements", { itemId: steel.id })) as any[]).filter((m) => m.movementType === "sale");
  return { ...file, steel, quote, saleMovements };
}

describe("a quote's issuer", () => {
  it("is frozen when the quote is sent, as an invoice's is, and kept through acceptance", async () => {
    const { service, customer, consulting } = await quotesFile({ profile: false });
    const profile = { companyName: "Old Name", address: "Ermou 1", city: "Athens", postalCode: "10563", taxId: "094014201" };
    await mutate(service, "businessProfile.saveBusinessProfile", profile);
    const quote = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] });
    expect(quote.issuerSnapshot).toBeNull();
    const move = async (status: string) =>
      mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status });
    const rename = async (companyName: string) =>
      mutate(service, "businessProfile.saveBusinessProfile", {
        ...profile, companyName, expectedVersion: (await call(service, "businessProfile.getBusinessProfile")).version,
      });

    const frozen = { name: "Old Name", taxId: "094014201", address: "Ermou 1", city: "Athens", postalCode: "10563" };
    expect((await move("sent")).issuerSnapshot).toMatchObject(frozen);
    await rename("New Name");
    expect((await call(service, "quotes.getQuote", { id: quote.id })).issuerSnapshot).toMatchObject(frozen);

    await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) });
    expect((await call(service, "quotes.getQuote", { id: quote.id })).issuerSnapshot).toMatchObject(frozen);

    // Sent does not go back to draft, and a declined quote stays final (cannot move or convert).
    const other = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] });
    const moveOther = async (status: string) =>
      mutate(service, "quotes.updateQuoteStatus", { id: other.id, expectedVersion: await versionOf(service, "quotes.getQuote", other.id), status });
    expect((await moveOther("sent")).issuerSnapshot).toMatchObject({ name: "New Name" });
    await expect(moveOther("draft")).rejects.toMatchObject({ status: 409 });
    await moveOther("declined");
    await expect(moveOther("sent")).rejects.toMatchObject({ status: 409 });
    await expect(
      mutate(service, "quotes.convertToSale", { id: other.id, expectedVersion: await versionOf(service, "quotes.getQuote", other.id) }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("refuses sending or accepting a draft quote while the business profile is incomplete, matching invoices", async () => {
    const { service, customer, consulting } = await quotesFile({ profile: false });
    const quote = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }] });
    await expect(
      mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "sent" }),
    ).rejects.toMatchObject({ status: 409, code: "BUSINESS_PROFILE_INCOMPLETE" });
    await expect(
      mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) }),
    ).rejects.toMatchObject({ status: 409, code: "BUSINESS_PROFILE_INCOMPLETE" });

    // Once the profile is saved, sending freezes it cleanly.
    await mutate(service, "businessProfile.saveBusinessProfile", { companyName: "Complete Name", address: "Ermou 1", city: "Athens", postalCode: "10563", taxId: "094014201" });
    const sent = await mutate(service, "quotes.updateQuoteStatus", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), status: "sent" });
    expect(sent.issuerSnapshot).toMatchObject({ name: "Complete Name" });
  });
});

describe("a quote's language (SPE-9)", () => {
  it("defaults to the business country's first language", async () => {
    for (const [country, language] of [["GR", "el"], ["DE", "de"], ["FR", "fr"]] as const) {
      const { service, customer, consulting } = await quotesFile({ country });
      const items = [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }];
      expect((await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items })).language).toBe(language);
    }
  });

  it("is chosen for the quote, kept through edits, and refused when the app has no wording for it", async () => {
    const { service, customer, consulting } = await quotesFile();
    const items = [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }];

    const quote = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, language: "fr", items });
    expect(quote.language).toBe("fr");
    expect((await mutate(service, "quotes.upsertQuote", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), customerId: customer.publicId, items })).language).toBe("fr");
    expect((await mutate(service, "quotes.upsertQuote", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), customerId: customer.publicId, language: "it", items })).language).toBe("it");
    // A quote saved without one is in the business country's language: English with no country.
    expect((await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items })).language).toBe("en");
    await expect(mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, language: "pt", items })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });
});

describe("converting an accepted quote", () => {
  it("creates exactly one customer sale, and a repeat with the same or a fresh client mutation id returns it", async () => {
    const { service, path, steel, quote, saleMovements } = await widgetQuote();
    const args = { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), clientMutationId: "convert-1" };
    const first = await call(service, "quotes.convertToSale", args);
    expect(await call(service, "quotes.convertToSale", args)).toEqual(first);
    expect(await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) })).toEqual(first);

    expect((await call(service, "customerSales.listCustomerSales")).map((s: any) => s.id)).toEqual([first.saleId]);
    expect((await saleMovements()).map((m) => m.quantity)).toEqual([-6]);
    expect((await call(service, "inventory.getInventoryItem", { id: steel.id })).currentStock).toBe(94);
    const db = await inspect(path);
    expect(db.all("SELECT count(*) AS n FROM customer_sales")).toEqual([{ n: 1 }]);
    expect(db.all("SELECT count(*) AS n FROM customer_sale_items")).toEqual([{ n: 1 }]);
  });

  it("writes nothing when the sale is refused for want of stock", async () => {
    const { service, path, quote, saleMovements } = await widgetQuote();
    await mutate(service, "quotes.upsertQuote", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id), customerId: quote.customerId, items: [{ catalogItemId: quote.items[0].catalogItemId, quantity: 60, unitPrice: 10 }] });
    await expect(mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) })).rejects.toMatchObject({ status: 409 });

    expect((await call(service, "quotes.getQuote", { id: quote.id })).status).toBe("sent");
    expect(await saleMovements()).toEqual([]);
    expect((await inspect(path)).all("SELECT count(*) AS n FROM customer_sales")).toEqual([{ n: 0 }]);
  });
});

describe("recording the customer's answer", () => {
  it("is in History with the desktop app as change source, for an accepted and a declined quote", async () => {
    const { service, customer, quote } = await widgetQuote();
    const other = await mutate(service, "quotes.upsertQuote", { customerId: customer.publicId, items: [{ catalogItemId: quote.items[0].catalogItemId, quantity: 1 }] });
    await mutate(service, "quotes.updateQuoteStatus", { id: other.id, expectedVersion: await versionOf(service, "quotes.getQuote", other.id), status: "declined" });
    const { saleId } = await mutate(service, "quotes.convertToSale", { id: quote.id, expectedVersion: await versionOf(service, "quotes.getQuote", quote.id) });

    const history = (await call(service, "activity.list")).entries
      .filter((e: any) => e.entityType === "quote" || e.entityType === "customer_sale")
      .map((e: any) => [e.entityType, e.entityId, e.action, e.after?.status ?? null, e.changeSource]);
    expect(history).toEqual(
      expect.arrayContaining([
        ["quote", other.id, "update", "declined", "desktop"],
        ["quote", quote.id, "update", "accepted", "desktop"],
        ["customer_sale", saleId, "create", null, "desktop"],
      ]),
    );
    expect(new Set(history.map((entry: unknown[]) => entry[4]))).toEqual(new Set(["desktop"]));
  });
});

describe("undoing quote changes in History", () => {
  const quoteEntries = async (service: Parameters<typeof call>[0], id: string) =>
    ((await call(service, "activity.list")).entries as Array<{ id: string; entityType: string; entityId: string; action: string; after?: { status?: string } }>)
      .filter((entry) => entry.entityType === "quote" && entry.entityId === id)
      .reverse(); // oldest first

  it("undoes delete, edit (lines included) and create, and blocks undoing an accepted conversion", async () => {
    const { service, customer, consulting } = await quotesFile();
    const created = await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      notes: "Original note",
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 100 }],
    });
    await mutate(service, "quotes.upsertQuote", {
      id: created.id,
      expectedVersion: await versionOf(service, "quotes.getQuote", created.id),
      customerId: customer.publicId,
      notes: "Edited note",
      items: [{ catalogItemId: consulting.id, quantity: 3, unitPrice: 80 }],
    });
    await mutate(service, "quotes.deleteQuote", { id: created.id, expectedVersion: await versionOf(service, "quotes.getQuote", created.id) });
    expect(await call(service, "quotes.getQuote", { id: created.id })).toBeNull();

    const entries = await quoteEntries(service, created.id);
    expect(entries.map((entry) => entry.action)).toEqual(["create", "update", "delete"]);

    // Undo delete -> restores quote and its edited lines.
    expect(await mutate(service, "activity.reverse", { id: entries[2]!.id })).toEqual({ reversed: true });
    expect(await call(service, "quotes.getQuote", { id: created.id })).toMatchObject({
      notes: "Edited note",
      subtotal: 240,
      total: 297.6,
      items: [expect.objectContaining({ quantity: 3, unitPrice: 80, netAmount: 240, lineTotal: 297.6 })],
    });

    // Undo edit -> restores original note, totals and lines.
    expect(await mutate(service, "activity.reverse", { id: entries[1]!.id })).toEqual({ reversed: true });
    expect(await call(service, "quotes.getQuote", { id: created.id })).toMatchObject({
      notes: "Original note",
      subtotal: 100,
      total: 124,
      items: [expect.objectContaining({ quantity: 1, unitPrice: 100, netAmount: 100, lineTotal: 124 })],
    });

    // Undo create -> soft-deletes the quote and its lines.
    expect(await mutate(service, "activity.reverse", { id: entries[0]!.id })).toEqual({ reversed: true });
    expect(await call(service, "quotes.getQuote", { id: created.id })).toBeNull();

    // An accepted quote cannot have its conversion or creation undone while its sale stands.
    const accepted = await mutate(service, "quotes.upsertQuote", {
      customerId: customer.publicId,
      items: [{ catalogItemId: consulting.id, quantity: 1, unitPrice: 50 }],
    });
    const { saleId } = await mutate(service, "quotes.convertToSale", {
      id: accepted.id,
      expectedVersion: await versionOf(service, "quotes.getQuote", accepted.id),
    });
    const acceptedEntries = await quoteEntries(service, accepted.id);
    const convertEntry = acceptedEntries.find((entry) => entry.action === "update" && entry.after?.status === "accepted")!;
    const createEntry = acceptedEntries.find((entry) => entry.action === "create")!;
    expect(await mutate(service, "activity.reverse", { id: convertEntry.id })).toEqual({
      reversed: false,
      reason: "blocked",
      blockers: [{ label: "Accepted quote", count: 1 }],
    });
    expect(await mutate(service, "activity.reverse", { id: createEntry.id })).toMatchObject({
      reversed: false,
      reason: "blocked",
      blockers: expect.arrayContaining([
        { label: "Sale", count: 1 },
        { label: "Accepted quote", count: 1 },
      ]),
    });
    expect((await call(service, "customerSales.listCustomerSales")).map((s: any) => s.id)).toEqual([saleId]);
  });
});
