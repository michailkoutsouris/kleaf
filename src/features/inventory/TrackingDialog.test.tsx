import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";
import { TrackingDialog } from "./TrackingDialog";
import type { InventoryItem } from "./inventory-storage";

const item = { id: "ITM-1", name: "Drill", sku: "DR-1", trackingMode: "lot" } as unknown as InventoryItem;

describe("TrackingDialog", () => {
  it("says the register failed to load and loads it again on Try again", async () => {
    const user = userEvent.setup();
    let online = false;
    serveRpc({
      "tracking.listLots": () =>
        online ? [{ id: "LOT-1", lotNumber: "L-2026-01", quantity: 4, receivedAt: Date.UTC(2026, 0, 5) }] : refusal("INTERNAL_ERROR", "offline", 500),
    });
    renderInApp(<TrackingDialog open onClose={() => {}} item={item} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    expect(within(screen.getByRole("dialog")).queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument();

    online = true;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("L-2026-01")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
