import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SupplierDialog from "./SupplierDialog";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

/** The business currency (none chosen yet: null). */
let currency: string | null = "GBP";
let service: ReturnType<typeof serveRpc>;
beforeEach(() => {
  currency = "GBP";
  service = serveRpc({ "suppliers.upsertSupplier": { id: "SUP-NEW" } });
});

/** A new supplier's dialog, for a business in `country` that keeps its books in `currency`. */
const renderDialog = async (country: string, onClose = vi.fn()) => {
  renderInApp(
    <MemoryRouter>
      <SupplierDialog open onClose={onClose} onSaved={vi.fn()} />
    </MemoryRouter>,
    { business: { country, currency } },
  );
};

/** The supplier write, once it is sent. */
const savedSupplier = () =>
  waitFor(() => {
    const [args] = service.sent("suppliers.upsertSupplier");
    if (!args) throw new Error("suppliers.upsertSupplier not sent yet");
    return args;
  });

describe("SupplierDialog", () => {
  it("starts a new supplier in the business country", async () => {
    const user = userEvent.setup();
    await renderDialog("DE");
    await user.type(screen.getByLabelText(/supplier name/i), "Beispiel Großhandel");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await savedSupplier()).toMatchObject({ country: "DEU" });
  });

  it("refuses a blank name under the field with the schema's message, and saves nothing", async () => {
    const user = userEvent.setup();
    await renderDialog("GR");

    await user.type(screen.getByLabelText(/supplier name/i), "   ");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await screen.findByText("Supplier name is required")).toBeInTheDocument();
    expect(screen.getByLabelText(/supplier name/i)).toHaveAttribute("aria-invalid", "true");
    expect(service.calls()).not.toContain("suppliers.upsertSupplier");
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
    expect(service.fetch.mock.calls.every(([url]) => url.startsWith("/api/rpc/"))).toBe(true);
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
