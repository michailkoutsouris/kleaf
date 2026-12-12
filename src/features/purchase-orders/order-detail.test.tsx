import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { appWrapper } from "@/test/render";
import { serveRpc } from "@/test/service";

import { useOrderDetail } from "./order-detail";

// History snapshots as the service stores them: column (snake_case) keys.
const entry = (id: string, createdAt: number, before: Record<string, unknown> | null, after: Record<string, unknown>) => ({
  id,
  createdAt,
  changeSource: "user",
  action: before ? "update" : "create",
  entityType: "purchase_order",
  entityId: "POR-EXP00001",
  entityLabel: "POR-EXP00001",
  before,
  after,
  reversedAt: null,
  reversalOfId: null,
  reversible: true,
});

describe("an expense's payment history", () => {
  it("lists each payment step from History's stored snapshots, by the record's field names", async () => {
    serveRpc({
      "purchaseOrders.getPurchaseOrder": null,
      "activity.list": {
        // Newest first, as activity.list answers.
        entries: [
          entry("ACT-3", 3, { payment_status: "partial", paid_amount: 40 }, { payment_status: "paid", paid_amount: 100 }),
          entry("ACT-2", 2, { payment_status: "unpaid", paid_amount: 0 }, { payment_status: "partial", paid_amount: 40 }),
          entry("ACT-1", 1, null, { payment_status: "unpaid", paid_amount: 0 }),
        ],
      } as never,
    });
    const { result } = renderHook(() => useOrderDetail({ id: "POR-EXP00001" }, true, ["paymentStatus", "paidAmount"]), { wrapper: appWrapper() });

    await waitFor(() => expect(result.current.changes).toHaveLength(3));
    expect(result.current.changes.map((change) => change.after)).toEqual([
      { paymentStatus: "unpaid", paidAmount: 0 },
      { paymentStatus: "partial", paidAmount: 40 },
      { paymentStatus: "paid", paidAmount: 100 },
    ]);
  });
});
