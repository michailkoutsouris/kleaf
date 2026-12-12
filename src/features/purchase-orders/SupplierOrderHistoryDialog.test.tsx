import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import SupplierOrderHistoryDialog from "./SupplierOrderHistoryDialog";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import { renderInApp } from "@/test/render";
import { serveRpc } from "@/test/service";

const supplier = { id: "SUP-AAAA0001", name: "Parts Co", currency: "EUR" } as InventorySupplier;

describe("SupplierOrderHistoryDialog", () => {
  it("reads the supplier's own orders, not the page's list", async () => {
    const service = serveRpc({
      "purchaseOrders.listPurchaseOrders": () =>
        [{ id: "POR-AAAA0001", supplierId: supplier.id, status: "sent", total: 120, currency: "EUR" }] as never,
    });
    renderInApp(<SupplierOrderHistoryDialog supplier={supplier} suppliers={[supplier]} onClose={vi.fn()} />);

    expect(await screen.findByText("POR-AAAA0001")).toBeInTheDocument();
    expect(service.sent("purchaseOrders.listPurchaseOrders")).toEqual([expect.objectContaining({ supplierId: supplier.id })]);
  });
});
