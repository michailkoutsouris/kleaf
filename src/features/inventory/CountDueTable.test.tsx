import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { queryClient } from "@/lib/query-client";
import { CountDueTable, type CountDueItem } from "./CountDueTable";

const DUE: CountDueItem[] = [
  { id: "ITM-NEVER001", name: "Washer", sku: "WASH-1", currentStock: 50, lastCountedAt: null, daysSinceCount: null },
  { id: "ITM-OLD00001", name: "Bolt", sku: "BOLT-8", currentStock: 12, lastCountedAt: Date.UTC(2026, 0, 5), daysSinceCount: 120 },
];

/** The local service's count-due list. */
const serve = (due: CountDueItem[]) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.endsWith("inventory.listCountDueItems") ? due : [])));

const renderTable = (onCount = vi.fn()) =>
  render(
    <QueryClientProvider client={queryClient}>
      <CountDueTable onCount={onCount} />
    </QueryClientProvider>,
  );

afterEach(() => queryClient.clear());

describe("CountDueTable", () => {
  it("lists the items due from the count-due list and starts a count from a row", async () => {
    serve(DUE);
    const onCount = vi.fn();
    renderTable(onCount);

    const washer = await screen.findByRole("row", { name: /Washer/ });
    expect(washer).toHaveTextContent("WASH-1");
    expect(washer).toHaveTextContent("Never counted");
    fireEvent.click(screen.getAllByRole("button", { name: "Count Stock" })[1]);
    expect(onCount).toHaveBeenCalledWith("ITM-OLD00001");
  });

  it("says when nothing is due", async () => {
    serve([]);
    renderTable();

    expect(await screen.findByText("No counts due")).toBeInTheDocument();
  });
});
