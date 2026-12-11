// The customer and supplier dialogs warn about a tax ID that fails its country's
// preset check and still send the save RPC with the tax ID as typed (#49).
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CustomerDialog from "@/components/customers/CustomerDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
// The business country the component sees; a test sets it.
const business = vi.hoisted(() => ({ country: null as string | null }));
// The dialog reads the price lists to offer; none here.
vi.mock("@/lib/rpc-hooks", () => ({ useRpcQuery: () => ({ data: undefined, isPending: false }) }));
vi.mock("@/context/BusinessContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/context/BusinessContext")>();
  return { ...actual, useBusiness: () => actual.businessOf({ country: business.country }) };
});
import { setLanguage } from "@/lib/i18n";

const rpcMutationMock = vi.hoisted(() => vi.fn());
const rpcQueryMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rpc-client")>()),
  rpcQuery: (...args: unknown[]) => rpcQueryMock(...args),
  rpcMutation: (...args: unknown[]) => rpcMutationMock(...args),
}));

vi.mock("@/hooks/use-organization-currency", () => import("@/test/business-currency"));
vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));
// The customer dialog shows every group of fields at once, the tax group among them.
vi.mock("@/hooks/use-tax-settings", () => ({
  useTaxSettings: () => ({ settings: { taxCodes: [], taxGroups: [], defaultTaxGroup: null }, loaded: true, language: "en", wording: () => "" }),
}));

// Fabricated Greek ΑΦΜ numbers: 123456783 passes the checksum, 123456784 does not.
const WARNING = /doesn't look like a valid Tax ID \(AFM\)/;

const mutationCalls = (rpc: string) =>
  rpcMutationMock.mock.calls.filter(([name]) => name === rpc).map(([, args]) => args);

describe("tax-ID warnings in the customer and supplier dialogs", () => {
  beforeEach(() => {
    setLanguage("en");
    business.country = "GR"; // new records start in the business country
    rpcQueryMock.mockResolvedValue([]);
    rpcMutationMock.mockImplementation(async (_rpc: string, args: Record<string, unknown>) => ({
      ...args,
      publicId: args.id,
      createdAt: 1,
      updatedAt: 1,
    }));
  });

  it("customer: warns about a mistyped ΑΦΜ, then saves it as typed with a fresh client mutation id", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/full name/i), "Typo Ltd");
    const taxId = screen.getByLabelText(/tax id/i);
    await user.type(taxId, "123456783");
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

    await user.clear(taxId);
    await user.type(taxId, "el 123 456 784");
    expect(screen.getByText(WARNING)).toBeVisible();
    expect(taxId).toHaveAccessibleDescription(WARNING);

    await user.click(screen.getByRole("button", { name: /add customer/i }));
    await user.click(screen.getByRole("button", { name: /add customer/i }));

    await waitFor(() => expect(mutationCalls("customers.upsertCustomer")).toHaveLength(2));
    const [first, second] = mutationCalls("customers.upsertCustomer");
    expect(first).toMatchObject({ fullName: "Typo Ltd", taxId: "el 123 456 784", country: "GRC" });
    expect(second).toMatchObject({ taxId: "el 123 456 784" });
    expect(first.clientMutationId).toEqual(expect.any(String));
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    // The check ran on this computer: nothing was looked up online.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("supplier: warns for Greece, not for a country without a preset, and saves the tax ID as typed", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    // The supplier dialog is one page of sections; its currency picker reads the route.
    render(
      <MemoryRouter>
        <SupplierDialog open onClose={vi.fn()} onSaved={vi.fn()} />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/supplier name/i), "Typo Wholesale");
    await user.type(screen.getByLabelText(/tax id/i), "12345");
    expect(screen.getByText(WARNING)).toBeVisible();

    await user.click(screen.getByRole("button", { name: /add supplier/i }));
    await waitFor(() => expect(mutationCalls("inventory.upsertInventorySupplier")).toHaveLength(1));
    expect(mutationCalls("inventory.upsertInventorySupplier")[0]).toMatchObject({
      name: "Typo Wholesale",
      taxId: "12345",
      country: "GRC",
    });

    await user.click(screen.getByRole("combobox", { name: /^country/i }));
    await user.click(screen.getByText("United States"));
    expect(screen.queryByText(/doesn't look like a valid/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add supplier/i }));
    await waitFor(() => expect(mutationCalls("inventory.upsertInventorySupplier")).toHaveLength(2));
    const [first, second] = mutationCalls("inventory.upsertInventorySupplier");
    expect(second).toMatchObject({ taxId: "12345", country: "USA" });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
