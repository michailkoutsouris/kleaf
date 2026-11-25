import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { setLanguage } from "@/lib/i18n";

const useRpcQueryMock = vi.fn();

vi.mock("@/lib/rpc-hooks", () => ({
  useRpcQuery: (...args: unknown[]) => useRpcQueryMock(...args),
}));

import { CountDueTable, type CountDueItem } from "@/components/inventory/CountDueTable";

const DUE: CountDueItem[] = [
  { id: "ITM-NEVER001", name: "Washer", sku: "WASH-1", currentStock: 50, lastCountedAt: null, daysSinceCount: null },
  { id: "ITM-OLD00001", name: "Bolt", sku: "BOLT-8", currentStock: 12, lastCountedAt: Date.UTC(2026, 0, 5), daysSinceCount: 120 },
];

describe("CountDueTable", () => {
  beforeEach(() => {
    setLanguage("en");
    useRpcQueryMock.mockReset();
  });

  it("lists the items due from the count-due list and starts a count from a row", () => {
    useRpcQueryMock.mockReturnValue({ data: DUE, isPending: false });
    const onCount = vi.fn();
    render(<CountDueTable onCount={onCount} />);

    expect(useRpcQueryMock).toHaveBeenCalledWith("inventory.listCountDueItems", {});
    const washer = screen.getByRole("row", { name: /Washer/ });
    expect(washer).toHaveTextContent("WASH-1");
    expect(washer).toHaveTextContent("Never counted");
    fireEvent.click(screen.getAllByRole("button", { name: "Count Stock" })[1]);
    expect(onCount).toHaveBeenCalledWith("ITM-OLD00001");
  });

  it("says when nothing is due", () => {
    useRpcQueryMock.mockReturnValue({ data: [], isPending: false });
    render(<CountDueTable onCount={vi.fn()} />);

    expect(screen.getByText("No counts due")).toBeInTheDocument();
  });
});
