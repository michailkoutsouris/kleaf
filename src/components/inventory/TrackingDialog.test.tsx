import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TrackingDialog } from "@/components/inventory/TrackingDialog";
import type { InventoryItem } from "@/lib/inventory-storage";

const refetch = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: () => ({ data: undefined, error: new Error("offline"), refetch }),
}));

const item = { id: "ITM-1", name: "Drill", sku: "DR-1", trackingMode: "lot" } as unknown as InventoryItem;

describe("TrackingDialog", () => {
  it("says the register failed to load and offers a retry instead of loading forever", () => {
    render(<TrackingDialog open onClose={() => {}} item={item} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    expect(screen.getByRole("dialog").querySelector("[aria-busy=true]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});
