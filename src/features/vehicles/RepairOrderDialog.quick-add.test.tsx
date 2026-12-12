import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import RepairOrderDialog from "./RepairOrderDialog";
import { queryClient } from "@/lib/query-client";

// The quick-add's own dialog has its own tests; here it only hands back the item it made.
vi.mock("@/features/inventory/InventoryItemDialog", () => ({
  default: ({ onSaved }: { onSaved: (item: unknown) => void }) => (
    <button type="button" onClick={() => onSaved({ id: "ITM-NEW", name: "Brake pad", sellingPrice: 30, currentStock: 4 })}>
      Make the item
    </button>
  ),
}));

/** The local service: a business file in euros, and empty lists for everything else it reads. */
beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const rpc = url.replace("/api/rpc/", "");
      if (rpc === "settings.getSettings") return Response.json({ version: 1, currency: "EUR" });
      return Response.json(rpc.includes(".list") ? [] : null);
    }),
  );
});
afterEach(() => queryClient.clear());

describe("RepairOrderDialog quick-add", () => {
  it("puts a part made from the side button on the order's first blank line", async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <RepairOrderDialog open onClose={() => {}} vehicles={[]} customers={[]} productsServices={[]} inventoryItems={[]} />
      </QueryClientProvider>,
    );

    await user.click(screen.getByRole("button", { name: "New inventory item" }));
    await user.click(await screen.findByRole("button", { name: "Make the item" }));

    const line = screen.getAllByRole("listitem")[0];
    expect(within(line).getByRole("combobox", { name: "Part" })).toHaveTextContent("Brake pad");
    expect(within(line).getAllByDisplayValue("30").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
