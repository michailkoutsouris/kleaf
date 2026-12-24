// What the customer accepted, beside the order's status: the dialog warns once the work costs more, and saves all the same.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import RepairOrderDialog from "./RepairOrderDialog";
import type { RepairOrderRecord } from "./vehicles-storage";
import { renderInApp } from "@/test/render";
import { serveRpc, type RpcAnswers } from "@/test/service";

vi.mock("@/lib/toast", () => ({ toast: vi.fn() }));

const order = {
  id: "ROR-1", publicId: "ROR-1", version: 5, vehicleId: "VEH-1", customerId: null, status: "in_progress", openedAt: "2026-12-21", currency: "EUR",
  totalAmount: 100, acceptedAt: "2026-12-22", acceptedTotal: 100,
  items: [{ id: "ROI-1", publicId: "ROI-1", lineType: "misc", description: "Bodywork", quantity: 1, unitPrice: 100, discountAmount: 0 }],
} as unknown as RepairOrderRecord;

describe("what the customer accepted of a repair order", () => {
  it("shows beside the status, warns of a higher total, and never stops the save", async () => {
    const service = serveRpc({ "vehicles.listVehicles": [{ publicId: "VEH-1", make: "Fiat", model: "Ducato", ownership: "customer" }] });
    const user = userEvent.setup();
    renderInApp(<RepairOrderDialog open onClose={() => {}} repairOrder={order} />, { business: { currency: "EUR" } });

    const status = await screen.findByRole("combobox", { name: /^Status/ });
    expect(status).toHaveAccessibleDescription("Accepted on Dec 22, 2026 for €100.00.");

    const price = screen.getByRole("spinbutton", { name: "Unit price" });
    await user.clear(price);
    await user.type(price, "120");
    await waitFor(() =>
      expect(status).toHaveAccessibleDescription(
        "Accepted on Dec 22, 2026 for €100.00. The order now comes to €120.00, more than the customer accepted. Once they accept it, save the order as Estimate, then as Approved again.",
      ),
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await service.firstSent("repairOrders.upsertRepairOrder")).toMatchObject({ id: "ROR-1", status: "in_progress", items: [{ unitPrice: 120 }] });
  });

  // Each of these says that the line of 100 has no tax to add; until it is read, the default 24% is added.
  const EXEMPT = { taxGroupId: "exempt" };
  it.each<[keyof RpcAnswers, Partial<RepairOrderRecord>, Partial<RepairOrderRecord["items"][number]>, unknown]>([
    ["customers.listCustomers", { customerId: "CUS-1" }, {}, [{ id: "CUS-1", publicId: "CUS-1", fullName: "Eleni", ...EXEMPT }]],
    ["catalog.listCatalogItems", {}, { lineType: "labor", productServiceId: "PSV-1" }, [{ id: "PSV-1", customName: "Bodywork", ...EXEMPT }]],
    ["inventory.listInventoryItems", {}, { lineType: "part", inventoryItemId: "ITM-1" }, [{ id: "ITM-1", name: "Door", ...EXEMPT }]],
    ["priceLists.getResolvedPrices", {}, {}, { prices: [{ pricesIncludeTax: true }] }],
  ])("is not said to be exceeded before %s has answered", async (read, fields, line, answer) => {
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    serveRpc({
      "settings.getSettings": {
        currency: "EUR", pricesIncludeTax: false, defaultTaxGroup: "vat",
        taxCodes: [{ id: "vat", label: { en: "VAT 24%" }, rate: 24, kind: "standard", note: {}, applyOnTop: false }],
        taxGroups: [{ id: "vat", label: { en: "VAT 24%" }, codes: ["vat"] }, { id: "exempt", label: { en: "Exempt" }, codes: [] }],
      },
      [read]: () => arrived.then(() => answer),
    });
    renderInApp(<RepairOrderDialog open onClose={() => {}} repairOrder={{ ...order, ...fields, items: [{ ...order.items[0]!, ...line }] } as RepairOrderRecord} />, { business: { currency: "EUR" } });

    const status = await screen.findByRole("combobox", { name: /^Status/ });
    const wrongTotal = () => screen.queryAllByText("€124.00").length;
    await waitFor(() => expect(wrongTotal()).toBeGreaterThan(0));
    expect(status).toHaveAccessibleDescription("Accepted on Dec 22, 2026 for €100.00.");
    arrive();
    await waitFor(() => expect(wrongTotal()).toBe(0));
    expect(status).toHaveAccessibleDescription("Accepted on Dec 22, 2026 for €100.00.");
  });

  it("goes when the status picked records a new yes or takes it back", async () => {
    serveRpc();
    const user = userEvent.setup();
    renderInApp(<RepairOrderDialog open onClose={() => {}} repairOrder={order} />, { business: { currency: "EUR" } });

    for (const [pick, shown] of [["Approved", 0], ["Awaiting parts", 1], ["Estimate", 0]] as const) {
      await user.click(await screen.findByRole("combobox", { name: /^Status/ }));
      await user.click(screen.getByRole("option", { name: pick }));
      await waitFor(() => expect(screen.queryAllByText(/^Accepted on/)).toHaveLength(shown));
    }
  });
});
