import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { formatDate } from "@/lib/formats";
import { renderInApp } from "@/test/render";
import { refusal, serveRpc } from "@/test/service";
import { TrackingDialog } from "./TrackingDialog";
import type { InventoryItem } from "./inventory-storage";

const lotItem = { id: "ITM-1", name: "Drill", sku: "DR-1", trackingMode: "lot" } as unknown as InventoryItem;
const serialItem = { id: "ITM-2", name: "Camera", sku: "CAM-1", trackingMode: "serial" } as unknown as InventoryItem;

describe("TrackingDialog", () => {
  it("says the register failed to load and loads it again on Try again", async () => {
    const user = userEvent.setup();
    let online = false;
    serveRpc({
      "tracking.listLots": () =>
        online
          ? [{ id: "LOT-1", lotNumber: "L-2026-01", quantityRemaining: 4, quantityReceived: 4, expiryDate: "2027-09-15", expired: false, receivedAt: Date.UTC(2026, 0, 5) }]
          : refusal("INTERNAL_ERROR", "offline", 500),
    });
    renderInApp(<TrackingDialog open onClose={() => {}} item={lotItem} />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    expect(within(screen.getByRole("dialog")).queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument();

    online = true;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("L-2026-01")).toBeInTheDocument();
    expect(screen.getByText(formatDate("2027-09-15"))).toBeInTheDocument();
    expect(screen.queryByText("2027-09-15")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("formats serial warranties and lookup results with one wording and locale dates", async () => {
    const user = userEvent.setup();
    serveRpc({
      "tracking.listSerials": () => [
        { id: "SER-1", serialNumber: "SN-1", status: "sold", receivedAt: Date.UTC(2025, 0, 10), soldAt: Date.UTC(2025, 0, 12), warrantyUntil: "2027-09-15", warrantyActive: true },
        { id: "SER-2", serialNumber: "SN-2", status: "sold", receivedAt: Date.UTC(2024, 0, 10), soldAt: Date.UTC(2024, 0, 12), warrantyUntil: "2025-01-12", warrantyActive: false },
      ],
      "tracking.lookupSerial": ({ serialNumber }: { serialNumber: string }) => ({
        matches:
          serialNumber === "SN-1"
            ? [{ id: "SER-1", serialNumber: "SN-1", itemName: "Camera", status: "sold", warrantyUntil: "2027-09-15", warrantyActive: true }]
            : [],
      }),
    });
    renderInApp(<TrackingDialog open onClose={() => {}} item={serialItem} />);

    expect(await screen.findByText(`Warranty active until ${formatDate("2027-09-15")}`)).toBeInTheDocument();
    expect(screen.getByText(`Warranty expired on ${formatDate("2025-01-12")}`)).toBeInTheDocument();

    const input = screen.getByLabelText("Warranty check");
    await user.type(input, "SN-1");
    await user.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByRole("status")).toHaveTextContent(`SN-1 · Camera · Sold · Warranty active until ${formatDate("2027-09-15")}`);

    await user.clear(input);
    await user.type(input, "SN-999");
    await user.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Serial not found in the register");
  });
});
