import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { TrackingDialog } from "./TrackingDialog";
import type { InventoryItem } from "./inventory-storage";

const item = { id: "ITM-1", name: "Drill", sku: "DR-1", trackingMode: "lot" } as unknown as InventoryItem;

afterEach(() => queryClient.clear());

describe("TrackingDialog", () => {
  it("says the register failed to load and loads it again on Try again", async () => {
    const user = userEvent.setup();
    let online = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        !url.endsWith("tracking.listLots")
          ? Response.json([])
          : online
            ? Response.json([{ id: "LOT-1", lotNumber: "L-2026-01", quantity: 4, receivedAt: Date.UTC(2026, 0, 5) }])
            : Response.json({ code: "INTERNAL_ERROR", message: "offline" }, { status: 500 }),
      ),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <TrackingDialog open onClose={() => {}} item={item} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to load data. Please try again.");
    expect(within(screen.getByRole("dialog")).queryByRole("status", { name: "Loading…" })).not.toBeInTheDocument();

    online = true;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("L-2026-01")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
