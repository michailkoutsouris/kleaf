// The customer and supplier dialogs warn about a tax ID that fails its country's
// preset check and still send the save RPC with the tax ID as typed (#49).
import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import CustomerDialog from "@/features/customers/CustomerDialog";
import SupplierDialog from "@/features/suppliers-orders/SupplierDialog";
import { queryClient } from "@/lib/query-client";
import { inBusiness } from "@/test/business";

// Fabricated Greek ΑΦΜ numbers: 123456783 passes the checksum, 123456784 does not.
const WARNING = /doesn't look like a valid Tax ID \(AFM\)/;

/** The local service: the settings, empty lists, and a save that echoes what it was sent. */
function stubService() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const args = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    if (url.endsWith("settings.getSettings")) return Response.json({ currency: "EUR", taxCodes: [], taxGroups: [], defaultTaxGroup: null, version: 1 });
    if (/\.upsert\w+$/.test(url)) return Response.json({ ...args, id: args.id ?? "X-1", publicId: args.id ?? "X-1", version: 1, createdAt: 1, updatedAt: 1 });
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  const sent = (rpc: string) =>
    fetchMock.mock.calls.filter(([url]) => url === `/api/rpc/${rpc}`).map(([, init]) => JSON.parse(String(init?.body)));
  return { fetchMock, sent };
}

// A Greek business: new records start in its country.
const renderInGreece = (ui: ReactElement) =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{inBusiness(ui, { country: "GR" })}</MemoryRouter>
    </QueryClientProvider>,
  );

afterEach(() => queryClient.clear());

describe("tax-ID warnings in the customer and supplier dialogs", () => {
  it("customer: warns about a mistyped ΑΦΜ, then saves it as typed with a fresh client mutation id", async () => {
    const user = userEvent.setup();
    const { fetchMock, sent } = stubService();
    renderInGreece(<CustomerDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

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

    await waitFor(() => expect(sent("customers.upsertCustomer")).toHaveLength(2));
    const [first, second] = sent("customers.upsertCustomer");
    expect(first).toMatchObject({ fullName: "Typo Ltd", taxId: "el 123 456 784", country: "GRC" });
    expect(second).toMatchObject({ taxId: "el 123 456 784" });
    expect(second.clientMutationId).not.toBe(first.clientMutationId);
    // The check ran on this computer: nothing went anywhere but the local service.
    expect(fetchMock.mock.calls.filter(([url]) => !url.startsWith("/api/rpc/"))).toEqual([]);
  });

  it("supplier: warns for Greece, not for a country without a preset, and saves the tax ID as typed", async () => {
    const user = userEvent.setup();
    const { fetchMock, sent } = stubService();
    renderInGreece(<SupplierDialog open onClose={vi.fn()} onSaved={vi.fn()} />);

    await user.type(screen.getByLabelText(/supplier name/i), "Typo Wholesale");
    await user.type(screen.getByLabelText(/tax id/i), "12345");
    expect(screen.getByText(WARNING)).toBeVisible();

    await user.click(screen.getByRole("button", { name: /add supplier/i }));
    await waitFor(() => expect(sent("inventory.upsertInventorySupplier")).toHaveLength(1));
    expect(sent("inventory.upsertInventorySupplier")[0]).toMatchObject({ name: "Typo Wholesale", taxId: "12345", country: "GRC" });

    await user.click(screen.getByRole("combobox", { name: /^country/i }));
    await user.click(screen.getByText("United States"));
    expect(screen.queryByText(/doesn't look like a valid/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /add supplier/i }));
    await waitFor(() => expect(sent("inventory.upsertInventorySupplier")).toHaveLength(2));
    expect(sent("inventory.upsertInventorySupplier")[1]).toMatchObject({ taxId: "12345", country: "USA" });
    expect(fetchMock.mock.calls.filter(([url]) => !url.startsWith("/api/rpc/"))).toEqual([]);
  });
});
