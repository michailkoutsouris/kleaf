import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SupplierDialog from "./SupplierDialog";
import type { InventorySupplier } from "./suppliers-storage";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";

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
const savedSupplier = () => service.firstSent("suppliers.upsertSupplier");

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

  it("saves at the version it was filled at when its supplier changes elsewhere meanwhile", async () => {
    const user = userEvent.setup();
    const service = serveRpc({ "suppliers.getSupplier": { id: "SUP-1", name: "Old Name", contacts: [], version: 2 }, "suppliers.upsertSupplier": { id: "SUP-1", name: "Old Name" } });
    // A page passes the live record, so it moves on under the open dialog.
    const dialog = (version: number, name: string) => (
      <MemoryRouter>
        <SupplierDialog open onClose={vi.fn()} supplier={{ id: "SUP-1", name, version } as InventorySupplier} />
      </MemoryRouter>
    );
    const { rerender } = renderInApp(dialog(2, "Old Name"), { business: { country: "GR", currency: "EUR" } });
    rerender(dialog(3, "Renamed elsewhere"));

    expect(await screen.findByLabelText(/supplier name/i)).toHaveValue("Old Name");
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await expect(service.firstSent("suppliers.upsertSupplier")).resolves.toMatchObject({ expectedVersion: 2 });
  });

  it("recovers from VERSION_CONFLICT by keeping the draft and reapplying at currentVersion", async () => {
    const user = userEvent.setup();
    let calls = 0;
    const conflictService = serveRpc({
      "suppliers.getSupplier": { id: "SUP-1", name: "Old Name", contacts: [], version: 2 },
      "suppliers.upsertSupplier": (args) => {
        calls += 1;
        if (calls === 1) {
          return refusal("VERSION_CONFLICT", "The record changed since it was loaded.", 409, {
            details: { expectedVersion: 2, currentVersion: 4, current: { publicId: "SUP-1", version: 4, deletedAt: null } },
          });
        }
        return { id: "SUP-1", name: (args as { name?: string }).name ?? "New Name", version: 5 };
      },
    });
    const onClose = vi.fn();
    const onSaved = vi.fn();
    const supplier = {
      id: "SUP-1",
      name: "Old Name",
      supplierType: "distributor",
      country: "GRC",
      paymentTerms: "net_30",
      paymentMethod: "bank_transfer",
      version: 2,
      createdAt: 1,
      updatedAt: 1,
    } as InventorySupplier;

    renderInApp(
      <MemoryRouter>
        <SupplierDialog open onClose={onClose} onSaved={onSaved} supplier={supplier} />
      </MemoryRouter>,
      { business: { country: "GR", currency: "GBP" } },
    );

    const nameInput = await screen.findByLabelText(/supplier name/i);
    await waitFor(() => expect(nameInput).toHaveValue("Old Name"));
    await user.clear(nameInput);
    await user.type(nameInput, "Revised Supplier");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    const alert = await screen.findByRole("alertdialog", { name: "Record changed" });
    expect(within(alert).getByText(/Current version/)).toHaveTextContent("4");
    expect(onClose).not.toHaveBeenCalled();

    await holdToConfirm(within(alert).getByRole("button", { name: /Hold to reapply changes/ }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(
      conflictService.sent("suppliers.upsertSupplier").map((a) => ({
        expectedVersion: (a as { expectedVersion?: number }).expectedVersion,
        name: (a as { name?: string }).name,
      })),
    ).toEqual([
      { expectedVersion: 2, name: "Revised Supplier" },
      { expectedVersion: 4, name: "Revised Supplier" },
    ]);
  });
});
