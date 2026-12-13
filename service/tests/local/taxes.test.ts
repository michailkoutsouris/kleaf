// Seam 1: the tax engine at the local service. Tax codes and groups live in
// the business file's settings; a sale line takes its group from the line,
// else the customer, else the catalog item, else the business default, and
// keeps a snapshot of the taxes it used.
import { describe, expect, it } from "vitest";

import { computeLineTaxes } from "../../../src/shared/tax-engine";
import type { LocalService } from "../../src/local/service";
import { call, mutate, freshBusinessFile, changeSettings, versionOf, addLocation } from "./helpers";

const code = (id: string, rate: number, extra: Record<string, unknown> = {}) => ({
  id,
  label: { en: id.toUpperCase() },
  rate,
  kind: "standard",
  note: {},
  applyOnTop: false,
  ...extra,
});

/** A business file taxed like a Canadian province: GST, PST, QST on top of GST, plus exempt and reverse-charge codes. */
async function taxedFile() {
  const file = await freshBusinessFile();
  const { service } = file;
  await changeSettings(service, "settings.updateCountrySettings", {
    taxCodes: [
      code("gst", 5),
      code("pst", 7),
      code("qst", 9.975, { applyOnTop: true }),
      code("exempt", 0, { kind: "exempt", note: { en: "Exempt supply, section 12" } }),
      code("reverse", 0, { kind: "reverse-charge", note: { en: "Reverse charge: the customer accounts for the tax" } }),
    ],
    taxGroups: [
      { id: "gst-pst", label: { en: "GST + PST" }, codes: ["gst", "pst"] },
      { id: "gst-qst", label: { en: "GST + QST" }, codes: ["gst", "qst"] },
      { id: "gst", label: { en: "GST" }, codes: ["gst"] },
      { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] },
      { id: "reverse", label: { en: "Reverse charge" }, codes: ["reverse"] },
    ],
    defaultTaxGroup: "gst",
    // The cases below are worked out on tax-included prices.
    pricesIncludeTax: true,
  });
  await addLocation(service, "HQ", "warehouse");
  const item = (customName: string, defaultPrice: number, taxGroupId?: string) =>
    mutate(service, "catalog.upsertCatalogItem", {
      customName,
      defaultPrice,
      itemType: "service",
      ...(taxGroupId ? { taxGroupId } : {}),
      manualTemplate: { templateName: customName },
    });
  return { ...file, item };
}

/** Saves a one-customer sale and returns it as the sales list shows it. */
async function sell(service: LocalService, lines: Array<Record<string, unknown>>, customerId?: string) {
  const id = `SAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  await mutate(service, "customerSales.upsertCustomerSale", {
    id,
    ...(customerId ? { customerId } : {}),
    date: "2026-03-01",
    paymentMethod: "cash",
    items: lines.map((line) => ({ quantity: 1, ...line })),
  });
  return (await call(service, "customerSales.listCustomerSales")).find((sale: any) => sale.id === id);
}

describe("a tax group of several codes", () => {
  it("puts each code's tax on the line, backed out of the tax-included price", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 11.2, "gst-pst");

    const sale = await sell(service, [{ catalogItemId: widget.id, unitPrice: 11.2 }]);

    expect(sale).toMatchObject({ amount: 11.2, netAmount: 10, taxAmount: 1.2 });
    expect(sale.items[0]).toMatchObject({
      lineTotal: 11.2,
      netAmount: 10,
      taxAmount: 1.2,
      taxGroupId: "gst-pst",
      taxes: [
        { code: "gst", label: { en: "GST" }, rate: 5, kind: "standard", amount: 0.5 },
        { code: "pst", label: { en: "PST" }, rate: 7, kind: "standard", amount: 0.7 },
      ],
    });
  });
});

describe("a code that applies on top of earlier taxes", () => {
  it("is computed on the net plus the taxes before it", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 115.47, "gst-qst");

    const sale = await sell(service, [{ catalogItemId: widget.id, unitPrice: 115.47 }]);

    // Net 100: GST 5% is 5.00, QST 9.975% of 105.00 is 10.47.
    expect(sale.items[0]).toMatchObject({
      lineTotal: 115.47,
      netAmount: 100,
      taxAmount: 15.47,
      taxes: [
        { code: "gst", amount: 5, applyOnTop: false },
        { code: "qst", amount: 10.47, applyOnTop: true },
      ],
    });
  });
});

describe("exempt and reverse-charge lines", () => {
  it.each([
    ["exempt", "exempt", "Exempt supply, section 12"],
    ["reverse", "reverse-charge", "Reverse charge: the customer accounts for the tax"],
  ])("carry no tax and the %s code's printed note", async (group, kind, note) => {
    const { service, item } = await taxedFile();
    const export_ = await item("Export", 50, group);

    const sale = await sell(service, [{ catalogItemId: export_.id, unitPrice: 50 }]);

    expect(sale).toMatchObject({ amount: 50, netAmount: 50, taxAmount: 0 });
    expect(sale.items[0].taxes).toEqual([
      { code: group, label: { en: group.toUpperCase() }, rate: 0, kind, note: { en: note }, applyOnTop: false, amount: 0 },
    ]);
  });
});

describe("which tax group a line uses", () => {
  it("is the line's own, else the customer's, else the item's, else the business default", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 10, "gst-pst");
    const plain = await item("Plain", 10);
    const exporter = await mutate(service, "customers.upsertCustomer", { fullName: "Exporter", country: "GRC", taxGroupId: "exempt" });
    expect(exporter.taxGroupId).toBe("exempt");

    const groupOf = async (line: Record<string, unknown>, customerId?: string) =>
      (await sell(service, [{ unitPrice: 10, ...line }], customerId)).items[0].taxGroupId;

    expect(await groupOf({ catalogItemId: widget.id, taxGroupId: "gst" }, exporter.publicId)).toBe("gst");
    expect(await groupOf({ catalogItemId: widget.id }, exporter.publicId)).toBe("exempt");
    expect(await groupOf({ catalogItemId: widget.id })).toBe("gst-pst");
    expect(await groupOf({ catalogItemId: plain.id })).toBe("gst");
  });

  it("is kept on the catalog item and the customer, as their lists and reads show it", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 10, "gst-pst");
    const exporter = await mutate(service, "customers.upsertCustomer", { fullName: "Exporter", country: "GRC", taxGroupId: "exempt" });

    expect(widget.taxGroupId).toBe("gst-pst");
    expect((await call(service, "catalog.listCatalogItems"))[0].taxGroupId).toBe("gst-pst");
    expect((await call(service, "catalog.getCatalogItem", { id: widget.id })).taxGroupId).toBe("gst-pst");
    expect((await call(service, "customers.listCustomers"))[0].taxGroupId).toBe("exempt");
    expect((await call(service, "customers.getCustomer", { id: exporter.publicId })).taxGroupId).toBe("exempt");
  });

  it("must be one of the business file's groups", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 10);

    await expect(sell(service, [{ catalogItemId: widget.id, unitPrice: 10, taxGroupId: "vat-99" }])).rejects.toMatchObject({
      status: 400,
      message: "The tax group does not exist: vat-99",
    });
    await expect(item("Gadget", 10, "vat-99")).rejects.toMatchObject({ status: 400 });
    await expect(
      mutate(service, "customers.upsertCustomer", { fullName: "Nobody", country: "GRC", taxGroupId: "vat-99" }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe("tax-included and tax-excluded prices", () => {
  const vat24 = {
    taxCodes: [{ id: "vat-24", label: { en: "VAT 24%" }, rate: 24, kind: "standard" as const, note: {}, applyOnTop: false }],
    taxGroups: [{ id: "vat-24", label: { en: "VAT 24%" }, codes: ["vat-24"] }],
    defaultTaxGroup: "vat-24",
  };

  it("backs the tax out of a tax-included price, which stays the gross", () => {
    expect(computeLineTaxes(vat24, { amount: 10, pricesIncludeTax: true, taxGroupId: "vat-24" })).toMatchObject({
      net: 8.06,
      tax: 1.94,
      gross: 10,
    });
  });

  it("adds the tax to a tax-excluded price, which stays the net", () => {
    expect(computeLineTaxes(vat24, { amount: 10, pricesIncludeTax: false, taxGroupId: "vat-24" })).toMatchObject({
      net: 10,
      tax: 2.4,
      gross: 12.4,
    });
  });

  it("rounds half away from zero", () => {
    // 5% of 10.10 is 0.505.
    const gst = { ...vat24, taxCodes: [{ ...vat24.taxCodes[0], rate: 5 }] };
    expect(computeLineTaxes(gst, { amount: 10.1, pricesIncludeTax: false, taxGroupId: "vat-24" }).tax).toBe(0.51);
  });
});

describe("a sale's prices from a price list or the catalog", () => {
  /** Widget (12.00, GST 5%) with a 10.00 tier on a tax-included Retail list and a tax-excluded Wholesale list, each with a customer. */
  async function listedFile() {
    const file = await taxedFile();
    const { service, item } = file;
    const widget = await item("Widget", 12, "gst");
    const gadget = await item("Gadget", 10, "gst");
    const customerOn = async (name: string, pricesIncludeTax: boolean) => {
      const list = await mutate(service, "priceLists.upsertPriceList", {
        name,
        pricesIncludeTax,
        items: [{ catalogItemId: widget.id, minQuantity: 1, unitPrice: 10 }],
      });
      return (await mutate(service, "customers.upsertCustomer", { fullName: `${name} buyer`, country: "GRC", priceListId: list.id })).publicId as string;
    };
    return { ...file, widget, gadget, retailBuyer: await customerOn("Retail", true), tradeBuyer: await customerOn("Wholesale", false) };
  }

  it("back the tax out of a tax-included list's price and add it to a tax-excluded list's", async () => {
    const { service, widget, retailBuyer, tradeBuyer } = await listedFile();

    const retail = await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], retailBuyer);
    const trade = await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], tradeBuyer);

    expect(retail).toMatchObject({ amount: 10, netAmount: 9.52, taxAmount: 0.48 });
    expect(retail.items[0]).toMatchObject({ unitPrice: 10, lineTotal: 10, netAmount: 9.52, taxAmount: 0.48 });
    expect(trade).toMatchObject({ amount: 10.5, netAmount: 10, taxAmount: 0.5 });
    expect(trade.items[0]).toMatchObject({ unitPrice: 10, lineTotal: 10.5, netAmount: 10, taxAmount: 0.5 });
  });

  it("take a price the list leaves to the catalog on the business default, as the price oracle says", async () => {
    const { service, widget, gadget, tradeBuyer } = await listedFile();

    const resolved = await call(service, "priceLists.getResolvedPrices", {
      customerId: tradeBuyer,
      lines: [
        { catalogItemId: widget.id, quantity: 1 },
        { catalogItemId: gadget.id, quantity: 1 },
      ],
    });
    expect(resolved.prices).toEqual([
      { catalogItemId: widget.id, quantity: 1, unitPrice: 10, source: "tier", minQuantity: 1, pricesIncludeTax: false },
      { catalogItemId: gadget.id, quantity: 1, unitPrice: 10, source: "default", pricesIncludeTax: true },
    ]);

    const sale = await sell(service, [{ catalogItemId: gadget.id, unitPrice: 10 }], tradeBuyer);
    expect(sale).toMatchObject({ amount: 10, netAmount: 9.52, taxAmount: 0.48 });
  });

  it("with no price list, take the catalog price on the business default, which a change switches for new sales", async () => {
    const { service, gadget } = await listedFile();
    const walkIn = await mutate(service, "customers.upsertCustomer", { fullName: "Walk-in", country: "GRC" });

    expect(await sell(service, [{ catalogItemId: gadget.id, unitPrice: 10 }])).toMatchObject({ amount: 10, netAmount: 9.52, taxAmount: 0.48 });

    await changeSettings(service, "settings.updateCountrySettings", { pricesIncludeTax: false });

    expect(await sell(service, [{ catalogItemId: gadget.id, unitPrice: 10 }])).toMatchObject({ amount: 10.5, netAmount: 10, taxAmount: 0.5 });
    expect(await sell(service, [{ catalogItemId: gadget.id, unitPrice: 10 }], walkIn.publicId)).toMatchObject({ amount: 10.5, netAmount: 10 });
  });

  it("stay as saved when a price list's setting or the business default changes", async () => {
    const { service, widget, gadget, retailBuyer, tradeBuyer } = await listedFile();
    const saved = [
      await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], retailBuyer),
      await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], tradeBuyer),
      await sell(service, [{ catalogItemId: gadget.id, unitPrice: 10 }]),
    ];

    for (const list of await call(service, "priceLists.listPriceLists")) {
      await mutate(service, "priceLists.upsertPriceList", { ...list, expectedVersion: list.version, pricesIncludeTax: !list.pricesIncludeTax });
    }
    await changeSettings(service, "settings.updateCountrySettings", { pricesIncludeTax: false });

    const sales = await call(service, "customerSales.listCustomerSales");
    expect(saved.map((sale) => sales.find((s: any) => s.id === sale.id))).toEqual(saved);
    // New sales take the new settings.
    expect(await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], retailBuyer)).toMatchObject({ amount: 10.5 });
    expect(await sell(service, [{ catalogItemId: widget.id, unitPrice: 10 }], tradeBuyer)).toMatchObject({ amount: 10 });
  });
});

describe("rounding", () => {
  it("rounds tax per line, and the sale's totals are the sums of its rounded lines", async () => {
    const { service, item } = await taxedFile();
    const sticker = await item("Sticker", 0.99, "gst");

    const sale = await sell(service, [0, 1, 2].map(() => ({ catalogItemId: sticker.id, unitPrice: 0.99 })));

    // Each 0.99 line carries 0.047 GST, rounded to 0.05; 2.97 taxed as one amount would carry 0.14.
    expect(sale.items.map((line: any) => [line.netAmount, line.taxAmount])).toEqual([
      [0.94, 0.05],
      [0.94, 0.05],
      [0.94, 0.05],
    ]);
    expect(sale).toMatchObject({ amount: 2.97, netAmount: 2.82, taxAmount: 0.15 });
  });
});

describe("tax codes and groups in settings", () => {
  it("are added, renamed and edited through dispatch", async () => {
    const { service } = await taxedFile();
    const taxes = async () => {
      const { taxCodes, taxGroups, defaultTaxGroup } = await call(service, "settings.getSettings");
      return { taxCodes, taxGroups, defaultTaxGroup };
    };

    await changeSettings(service, "settings.saveTaxCode", code("hst", 13));
    await changeSettings(service, "settings.saveTaxCode", { ...code("gst", 6), label: { en: "Goods and services tax" } });
    await changeSettings(service, "settings.saveTaxGroup", { id: "hst", label: { en: "HST" }, codes: ["hst"], isDefault: true });
    await changeSettings(service, "settings.saveTaxGroup", { id: "gst-pst", label: { en: "GST and PST" }, codes: ["pst", "gst"] });

    const after = await taxes();
    expect(after.taxCodes.map((c: any) => [c.id, c.rate])).toEqual([
      ["gst", 6],
      ["pst", 7],
      ["qst", 9.975],
      ["exempt", 0],
      ["reverse", 0],
      ["hst", 13],
    ]);
    expect(after.taxCodes[0].label).toEqual({ en: "Goods and services tax" });
    expect(after.taxGroups.find((g: any) => g.id === "gst-pst")).toEqual({ id: "gst-pst", label: { en: "GST and PST" }, codes: ["pst", "gst"] });
    expect(after.taxGroups.at(-1)).toEqual({ id: "hst", label: { en: "HST" }, codes: ["hst"] });
    expect(after.defaultTaxGroup).toBe("hst");
  });

  it("sent without an id are named by the service", async () => {
    const { service } = await taxedFile();
    const { id: _id, ...hst } = code("hst", 13);
    const { taxCodes } = await changeSettings(service, "settings.saveTaxCode", hst);
    const added = taxCodes.at(-1);
    expect(added).toMatchObject({ id: expect.stringMatching(/^TAX-/), rate: 13 });
    const { taxGroups } = await changeSettings(service, "settings.saveTaxGroup", { label: { en: "HST" }, codes: [added.id], isDefault: true });
    expect(taxGroups.at(-1)).toEqual({ id: expect.stringMatching(/^TXG-/), label: { en: "HST" }, codes: [added.id] });
    expect((await call(service, "settings.getSettings")).defaultTaxGroup).toBe(taxGroups.at(-1).id);
  });

  it("refuse a group naming a code the business file does not have", async () => {
    const { service } = await taxedFile();
    await expect(
      changeSettings(service, "settings.saveTaxGroup", { id: "both", label: { en: "Both" }, codes: ["gst", "missing"] }),
    ).rejects.toMatchObject({ status: 400, message: "Tax group both names a tax code that does not exist: missing" });
  });

  it("can change a rate without changing a sale already saved", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 11.2, "gst-pst");
    const saved = await sell(service, [{ catalogItemId: widget.id, unitPrice: 11.2 }]);

    await changeSettings(service, "settings.saveTaxCode", code("gst", 6));

    const sales = await call(service, "customerSales.listCustomerSales");
    expect(sales.find((sale: any) => sale.id === saved.id)).toEqual(saved);
    expect(saved.items[0].taxes[0]).toMatchObject({ code: "gst", rate: 5, amount: 0.5 });
    // A new sale takes the new rate: 11.20 at 6% + 7% backs out 0.59 GST and 0.69 PST.
    expect((await sell(service, [{ catalogItemId: widget.id, unitPrice: 11.2 }])).items[0].taxes.map((t: any) => [t.rate, t.amount])).toEqual([
      [6, 0.59],
      [7, 0.69],
    ]);
  });

  it("clears unused rate/applyOnTop on untaxed kinds and unused note on kinds that do not print one", async () => {
    const { service } = await taxedFile();
    await changeSettings(service, "settings.saveTaxCode", code("std-note", 10, { kind: "standard", note: { en: "Unused" } }));
    await changeSettings(service, "settings.saveTaxCode", code("ex-rate", 24, { kind: "exempt", note: { en: "Exempt" }, applyOnTop: true }));
    await changeSettings(service, "settings.saveTaxCode", code("zero-both", 5, { kind: "zero", note: { en: "Unused" }, applyOnTop: true }));
    const { taxCodes } = await call(service, "settings.getSettings");
    expect(taxCodes.find((c: any) => c.id === "std-note")).toMatchObject({ rate: 10, note: {}, applyOnTop: false });
    expect(taxCodes.find((c: any) => c.id === "ex-rate")).toMatchObject({ rate: 0, note: { en: "Exempt" }, applyOnTop: false });
    expect(taxCodes.find((c: any) => c.id === "zero-both")).toMatchObject({ rate: 0, note: {}, applyOnTop: false });
  });
});

describe("undoing a sale edit in History", () => {
  it("brings back the lines' tax snapshots", async () => {
    const { service, item } = await taxedFile();
    const widget = await item("Widget", 11.2, "gst-pst");
    const saved = await sell(service, [{ catalogItemId: widget.id, unitPrice: 11.2 }]);
    await mutate(service, "customerSales.upsertCustomerSale", {
      id: saved.id,
      expectedVersion: await versionOf(service, "customerSales.listCustomerSales", saved.id),
      date: saved.date,
      paymentMethod: "cash",
      items: [{ id: saved.items[0].id, catalogItemId: widget.id, quantity: 1, unitPrice: 11.2, taxGroupId: "exempt" }],
    });

    const edit = (await call(service, "activity.list")).entries.find((e: any) => e.entityType === "customer_sale" && e.action === "update");
    await mutate(service, "activity.reverse", { id: edit.id });

    // The undo is a new save of the sale, so only its version moves on.
    expect((await call(service, "customerSales.listCustomerSales"))[0]).toEqual({ ...saved, version: expect.any(Number) });
  });
});
