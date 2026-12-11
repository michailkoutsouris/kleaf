import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SupplierDialog from "@/components/suppliers/SupplierDialog";
// The business country the component sees; a test sets it.
const business = vi.hoisted(() => ({ country: null as string | null }));
vi.mock("@/context/BusinessContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/context/BusinessContext")>();
  return { ...actual, useBusiness: () => actual.businessOf({ country: business.country }) };
});

const saveInventorySupplierMock = vi.fn();
const businessCurrency = vi.hoisted(() => ({ code: "GBP" as string | null }));

vi.mock("@/hooks/use-organization-currency", async () => {
  const pounds = await import("@/test/business-currency");
  return {
    useOrganizationCurrency: () =>
      businessCurrency.code ? pounds.useOrganizationCurrency() : { currencyCode: null, currencySuffix: "", formatAmount: String },
  };
});

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
// A new supplier reads nothing; the dialog's queries stay off.
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined, isError: false }) }));

vi.mock("@/lib/suppliers-storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/suppliers-storage")>()),
  saveInventorySupplier: (...args: unknown[]) => saveInventorySupplierMock(...args),
}));

describe("SupplierDialog", () => {
  beforeEach(() => {
    business.country = "GR";
  });

  it("starts a new supplier in the business country", async () => {
    const user = userEvent.setup();
    business.country = "DE";
    saveInventorySupplierMock.mockResolvedValue({ id: "SUP-DE0001" });

    render(<MemoryRouter><SupplierDialog open onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);
    await user.type(screen.getByLabelText(/supplier name/i), "Beispiel Großhandel");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    await waitFor(() => expect(saveInventorySupplierMock).toHaveBeenCalledWith(expect.objectContaining({ country: "DEU" })));
  });

  it("refuses a too-short name under the field with the schema's message, and saves nothing", async () => {
    const user = userEvent.setup();
    saveInventorySupplierMock.mockClear();
    render(<MemoryRouter><SupplierDialog open onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);

    await user.type(screen.getByLabelText(/supplier name/i), " A ");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(await screen.findByText("Supplier name must be at least 2 characters")).toBeInTheDocument();
    expect(screen.getByLabelText(/supplier name/i)).toHaveAttribute("aria-invalid", "true");
    expect(saveInventorySupplierMock).not.toHaveBeenCalled();
  });

  it("saves an address typed by hand exactly as typed, with no suggestions", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    saveInventorySupplierMock.mockResolvedValue({ id: "SUP-TYPED001" });

    render(<MemoryRouter><SupplierDialog open onClose={vi.fn()} onSaved={vi.fn()} /></MemoryRouter>);

    await user.type(screen.getByLabelText(/supplier name/i), "Example Wholesale");
    await user.type(screen.getByRole("textbox", { name: "Address" }), "Industrial Area, Block 7");
    await user.type(screen.getByRole("textbox", { name: "City" }), "Thessaloniki");
    await user.type(screen.getByRole("textbox", { name: "Postal code" }), "570 22");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    expect(saveInventorySupplierMock).toHaveBeenCalledWith(
      expect.objectContaining({
        address: "Industrial Area, Block 7",
        city: "Thessaloniki",
        postalCode: "570 22",
        country: "GRC",
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // Regression (ticket/40's business currency, null until chosen): the form fell back
  // to that null currency, refused to save and stayed open.
  it("saves and closes on a business file with no currency yet, naming none for the supplier", async () => {
    businessCurrency.code = null;
    const user = userEvent.setup();
    const onClose = vi.fn();
    saveInventorySupplierMock.mockResolvedValue({ id: "SUP-NOCUR001" });

    render(<MemoryRouter><SupplierDialog open onClose={onClose} onSaved={vi.fn()} /></MemoryRouter>);
    await user.type(screen.getByLabelText(/supplier name/i), "Beta Oils");
    await user.click(screen.getByRole("button", { name: /add supplier/i }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saveInventorySupplierMock).toHaveBeenCalledWith(expect.objectContaining({ name: "Beta Oils", currency: undefined }));
    businessCurrency.code = "GBP";
  });
});
