import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SupplierDialog from "./SupplierDialog";
import { queryClient } from "@/lib/query-client";
import { businessWrapper } from "@/test/business";

/** The local service: settings in `currency` (none chosen yet: null); every request is kept in `sent`. */
let currency: string | null = "GBP";
let sent: Array<{ url: string; args: Record<string, unknown> }> = [];
beforeEach(() => {
  currency = "GBP";
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, args: JSON.parse(String(init.body)) });
      if (url.endsWith("/settings.getSettings")) return Response.json({ currency, version: 1 });
      return Response.json(url.includes(".list") ? [] : { id: "SUP-NEW" });
    }),
  );
});
afterEach(() => queryClient.clear());

/** A new supplier's dialog, for a business in `country`, once the settings are in. */
const renderDialog = async (country: string, onClose = vi.fn()) => {
  const Business = businessWrapper({ country });
  render(
    <QueryClientProvider client={queryClient}>
      <Business>
        <MemoryRouter>
          <SupplierDialog open onClose={onClose} onSaved={vi.fn()} />
        </MemoryRouter>
      </Business>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(queryClient.getQueryData(["rpc", "settings", "getSettings", {}])).toBeDefined());
};

/** The supplier write, once it is sent. */
const savedSupplier = () => waitFor(() => sent.find(({ url }) => url === "/api/rpc/inventory.upsertInventorySupplier")!.args);

describe("SupplierDialog", () => {
  it("starts a new supplier in the business country", async () => {
    const user = userEvent.setup();
    await renderDialog("DE");
    await user.type(screen.getByLabelText(/supplier name/i), "Beispiel Großhandel");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await savedSupplier()).toMatchObject({ country: "DEU" });
  });

  it("refuses a too-short name under the field with the schema's message, and saves nothing", async () => {
    const user = userEvent.setup();
    await renderDialog("GR");

    await user.type(screen.getByLabelText(/supplier name/i), " A ");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await screen.findByText("Supplier name must be at least 2 characters")).toBeInTheDocument();
    expect(screen.getByLabelText(/supplier name/i)).toHaveAttribute("aria-invalid", "true");
    expect(sent.map(({ url }) => url)).not.toContain("/api/rpc/inventory.upsertInventorySupplier");
  });

  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    await renderDialog("GR");

    await user.type(screen.getByLabelText(/supplier name/i), "Example Wholesale");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Industrial Area, Block 7");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Thessaloniki");
    await user.type(screen.getByRole("textbox", { name: "Postal code" }), "570 22");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await savedSupplier()).toMatchObject({
      address: "Industrial Area, Block 7",
      city: "Thessaloniki",
      postalCode: "570 22",
      country: "GRC",
    });
    // Nothing is looked up anywhere but the local service.
    expect(sent.every(({ url }) => url.startsWith("/api/rpc/"))).toBe(true);
  });

  // Regression: with no business currency chosen yet, the form fell back to that
  // null currency, refused to save and stayed open.
  it("saves and closes on a business file with no currency yet, naming none for the supplier", async () => {
    currency = null;
    const user = userEvent.setup();
    const onClose = vi.fn();
    await renderDialog("GR", onClose);
    await user.type(screen.getByLabelText(/supplier name/i), "Beta Oils");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = await savedSupplier();
    expect(saved).toMatchObject({ name: "Beta Oils" });
    expect(saved).not.toHaveProperty("currency");
  });
});
