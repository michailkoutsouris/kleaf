import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";

import RepairOrderDialog from "@/components/vehicles/RepairOrderDialog";

vi.mock("@/hooks/use-organization-currency", () => ({ useOrganizationCurrency: () => ({ currencyCode: "EUR" }) }));
vi.mock("@/lib/rpc-hooks", async () => ({
  ...(await vi.importActual<typeof import("@/lib/rpc-hooks")>("@/lib/rpc-hooks")),
  useRpcQuery: () => ({ data: undefined }),
}));
vi.mock("@/lib/storage", async () => ({
  ...(await vi.importActual<typeof import("@/lib/storage")>("@/lib/storage")),
  getPersonnel: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/components/locations/LocationSelect", () => ({ LocationSelect: () => <div data-testid="location-select" /> }));
// The quick-add's own dialog: it hands back the item it made.
vi.mock("@/components/inventory/InventoryItemDialog", () => ({
  default: ({ onUpdate }: { onUpdate: (item: unknown) => void }) => (
    <button type="button" onClick={() => onUpdate({ id: "ITM-NEW", name: "Brake pad", sellingPrice: 30, currentStock: 4 })}>
      Make the item
    </button>
  ),
}));

beforeAll(() => {
  Object.assign(HTMLElement.prototype, {
    hasPointerCapture: () => false,
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
    scrollIntoView: () => {},
  });
});

describe("RepairOrderDialog quick-add", () => {
  it("puts a part made from the side button on the order's first blank line", async () => {
    const user = userEvent.setup();
    render(
      <RepairOrderDialog open onClose={() => {}} vehicles={[]} customers={[]} productsServices={[]} inventoryItems={[]} />,
    );

    await user.click(screen.getByRole("button", { name: "New inventory item" }));
    await user.click(await screen.findByRole("button", { name: "Make the item" }));

    const line = screen.getAllByRole("listitem")[0];
    expect(within(line).getByRole("combobox", { name: "Part" })).toHaveTextContent("Brake pad");
    expect(within(line).getAllByDisplayValue("30").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
