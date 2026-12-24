import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { TaxSettingsCard } from "./TaxSettingsCard";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcFixture } from "@/test/service";

const settings: RpcFixture<"settings.getSettings"> = {
  version: 1,
  taxCodes: [
    { id: "gst", label: { en: "GST" }, rate: 5, kind: "standard", note: {}, applyOnTop: false },
    { id: "pst", label: { en: "PST" }, rate: 7, kind: "standard", note: {}, applyOnTop: false },
    { id: "exempt", label: { en: "Export" }, rate: 0, kind: "exempt", note: { en: "Exempt export" }, applyOnTop: false },
  ],
  taxGroups: [
    { id: "gst", label: { en: "GST only" }, codes: ["gst"] },
    { id: "exempt", label: { en: "Exempt" }, codes: ["exempt"] },
  ],
  defaultTaxGroup: "gst",
  pricesIncludeTax: true,
};

/** The local service: settings.getSettings answers `settings`; each settings write answers the next version. */
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  const saved = { version: 2 };
  service = serveRpc({
    "settings.getSettings": settings,
    "settings.updateCountrySettings": saved,
    "settings.updateProcurementSettings": saved,
    "settings.saveTaxCode": saved,
    "settings.saveTaxGroup": saved,
  });
});

/** The card once the settings have loaded. */
const renderCard = async () => {
  renderInApp(<TaxSettingsCard />);
  await screen.findByText("GST only");
};


describe("Whether catalog prices include tax", () => {
  it("shows the business default and saves a change", async () => {
    const user = userEvent.setup();
    await renderCard();

    const prices = screen.getByRole("switch", { name: "Catalog prices include tax" });
    expect(prices).toBeChecked();
    await user.click(prices);

    expect(await service.firstSent("settings.updateCountrySettings")).toEqual(expect.objectContaining({ pricesIncludeTax: false, expectedVersion: 1 }));
  });
});

describe("Whether costs include tax", () => {
  it("follows the catalog prices until the business has said, and saves its answer alone", async () => {
    const user = userEvent.setup();
    await renderCard();

    const costs = screen.getByRole("switch", { name: "Costs include tax" });
    expect(costs).toBeChecked();
    await user.click(costs);

    expect(await service.firstSent("settings.updateProcurementSettings")).toEqual({ costsIncludeTax: false, expectedVersion: 1, clientMutationId: expect.any(String) });
    expect(service.sent("settings.updateCountrySettings")).toEqual([]);
  });

  it("shows the business's own answer, whatever its catalog prices are", async () => {
    service = serveRpc({ "settings.getSettings": { ...settings, procurement: { costsIncludeTax: false } } });
    await renderCard();
    expect(screen.getByRole("switch", { name: "Costs include tax" })).not.toBeChecked();
    expect(screen.getByRole("switch", { name: "Catalog prices include tax" })).toBeChecked();
  });
});

describe("Tax codes and groups settings", () => {
  it("lists the business file's codes and groups, marking the default group", async () => {
    await renderCard();

    const codes = screen.getByRole("region", { name: "Tax codes" });
    expect(within(codes).getByText("GST")).toHaveAttribute("lang", "en");
    expect(within(codes).getByText("5% · Standard")).toBeInTheDocument();
    expect(within(codes).getByText(/^Exempt ·/)).toHaveTextContent("Exempt · Exempt export");
    // The business file's own wording is marked with its language; the interface's is not.
    expect(within(codes).getByText("Exempt export")).toHaveAttribute("lang", "en");
    const groups = screen.getByRole("region", { name: "Tax groups" });
    expect(within(groups).getByText("GST only")).toBeInTheDocument();
    expect(within(groups).getByText(/Business default/)).toHaveTextContent("GST · Business default");
  });

  it("adds a tax code", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax code" }));
    await user.type(screen.getByLabelText(/^Name/), "QST");
    await user.type(screen.getByLabelText(/^Rate/), "9.975");
    await user.click(screen.getByRole("switch", { name: "Apply on top of earlier taxes" }));
    await user.click(screen.getByRole("button", { name: "Add tax code" }));

    expect(await service.firstSent("settings.saveTaxCode")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      label: { en: "QST" },
      rate: 9.975,
      kind: "standard",
      note: {},
      applyOnTop: true,
    });
  });

  it("says what is wrong with a refused tax code and focuses the first such field", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax code" }));
    await user.type(screen.getByLabelText(/^Rate/), "150");
    await user.click(screen.getByRole("button", { name: "Add tax code" }));

    expect(service.calls().filter((rpc) => rpc !== "settings.getSettings")).toEqual([]);
    expect(screen.getByLabelText(/^Name/)).toHaveAccessibleDescription("Name is required");
    expect(screen.getByLabelText(/^Name/)).toHaveFocus();
    expect(screen.getByLabelText(/^Rate/)).toHaveAccessibleDescription("Rate must be between 0 and 100");
  });

  it("renames a tax code and changes its rate, keeping its id", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Edit GST" }));
    const name = screen.getByLabelText(/^Name/);
    await user.clear(name);
    await user.type(name, "Goods and services tax");
    const rate = screen.getByLabelText(/^Rate/);
    await user.clear(rate);
    await user.type(rate, "6");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await service.firstSent("settings.saveTaxCode")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      id: "gst",
      label: { en: "Goods and services tax" },
      rate: 6,
      kind: "standard",
      note: {},
      applyOnTop: false,
    });
  });

  it("shows rate and apply-on-top only for kinds that charge tax, and note only for kinds that print one", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax code" }));
    // Standard starts with Rate and Apply on top, no Note.
    expect(screen.getByLabelText(/^Rate/)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Apply on top of earlier taxes" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Note printed on documents")).not.toBeInTheDocument();

    // Switching to Exempt hides Rate and Apply on top, shows Note, and saves 0%.
    await user.click(screen.getByRole("combobox", { name: "Kind" }));
    await user.click(screen.getByRole("option", { name: "Exempt" }));
    expect(screen.queryByLabelText(/^Rate/)).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "Apply on top of earlier taxes" })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), "Medical");
    await user.type(screen.getByLabelText("Note printed on documents"), "Exempt medical supply");
    await user.click(screen.getByRole("button", { name: "Add tax code" }));

    expect(await service.firstSent("settings.saveTaxCode")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      label: { en: "Medical" },
      rate: 0,
      kind: "exempt",
      note: { en: "Exempt medical supply" },
      applyOnTop: false,
    });
  });

  it("hides both rate and note for zero-rated codes", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax code" }));
    await user.click(screen.getByRole("combobox", { name: "Kind" }));
    await user.click(screen.getByRole("option", { name: "Zero-rated" }));
    expect(screen.queryByLabelText(/^Rate/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Note printed on documents")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Name/), "Zero");
    await user.click(screen.getByRole("button", { name: "Add tax code" }));

    expect(await service.firstSent("settings.saveTaxCode")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      label: { en: "Zero" },
      rate: 0,
      kind: "zero",
      note: {},
      applyOnTop: false,
    });
  });

  it("adds a tax group of codes in the order they were picked, as the business default", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax group" }));
    await user.type(screen.getByLabelText(/^Name/), "PST + GST");
    await user.click(screen.getByRole("checkbox", { name: "PST" }));
    await user.click(screen.getByRole("checkbox", { name: "GST" }));
    await user.click(screen.getByRole("switch", { name: "Business default" }));
    await user.click(screen.getByRole("button", { name: "Add tax group" }));

    expect(await service.firstSent("settings.saveTaxGroup")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      label: { en: "PST + GST" },
      codes: ["pst", "gst"],
      isDefault: true,
    });
  });
});
