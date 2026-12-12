import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaxSettingsCard } from "./TaxSettingsCard";
import { queryClient } from "@/lib/query-client";

const settings = {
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

/** The local service: settings.getSettings answers `settings`; every write is kept in `sent`. */
let sent: Array<{ rpc: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "settings.getSettings") return Response.json(settings);
      sent.push({ rpc, args: JSON.parse(String(init.body)) });
      return Response.json({ version: 2 });
    }),
  );
});
afterEach(() => queryClient.clear());

/** The card once the settings have loaded. */
const renderCard = async () => {
  render(
    <QueryClientProvider client={queryClient}>
      <TaxSettingsCard />
    </QueryClientProvider>,
  );
  await screen.findByText("GST only");
};

/** The one write sent to `rpc`, once it has been sent. */
const written = (rpc: string) => waitFor(() => sent.find((call) => call.rpc === rpc)!.args);

describe("Whether catalog prices include tax", () => {
  it("shows the business default and saves a change", async () => {
    const user = userEvent.setup();
    await renderCard();

    const prices = screen.getByRole("switch", { name: "Catalog prices include tax" });
    expect(prices).toBeChecked();
    await user.click(prices);

    expect(await written("settings.updateCountrySettings")).toEqual(expect.objectContaining({ pricesIncludeTax: false, expectedVersion: 1 }));
  });
});

describe("Tax codes and groups settings", () => {
  it("lists the business file's codes and groups, marking the default group", async () => {
    await renderCard();

    const codes = screen.getByRole("region", { name: "Tax codes" });
    expect(within(codes).getByText("GST")).toHaveAttribute("lang", "en");
    expect(within(codes).getByText("5% · Standard")).toBeInTheDocument();
    expect(within(codes).getByText(/^0% · Exempt/)).toHaveTextContent("0% · Exempt · Exempt export");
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

    expect(await written("settings.saveTaxCode")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      id: expect.stringMatching(/^TAX-/),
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

    expect(sent).toEqual([]);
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

    expect(await written("settings.saveTaxCode")).toEqual({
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

  it("adds a tax group of codes in the order they were picked, as the business default", async () => {
    const user = userEvent.setup();
    await renderCard();

    await user.click(screen.getByRole("button", { name: "Add tax group" }));
    await user.type(screen.getByLabelText(/^Name/), "PST + GST");
    await user.click(screen.getByRole("checkbox", { name: "PST" }));
    await user.click(screen.getByRole("checkbox", { name: "GST" }));
    await user.click(screen.getByRole("switch", { name: "Business default" }));
    await user.click(screen.getByRole("button", { name: "Add tax group" }));

    expect(await written("settings.saveTaxGroup")).toEqual({
      clientMutationId: expect.any(String),
      expectedVersion: 1,
      id: expect.stringMatching(/^TXG-/),
      label: { en: "PST + GST" },
      codes: ["pst", "gst"],
      isDefault: true,
    });
  });
});
