import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { usePaidRecord, type PaidRecord } from "./payments-storage";

const opened: PaidRecord = { kind: "customer_sale", id: "SAL-1", version: 1, total: 100, paidAmount: 40, paymentStatus: "partial", payments: [], paymentMethod: "cash", closed: false };
const sums = { version: 3, total: 100, paidAmount: 65, paymentStatus: "partial" as const, payments: [], paymentMethod: "card" as const, closed: false };

describe("the record a dialog keeps open beside its payments", () => {
  it("takes the sums, the method and the version a payment left, until the record itself is read again", () => {
    const { result, rerender } = renderHook((record: PaidRecord) => usePaidRecord(record), { initialProps: opened });
    act(() => result.current.onPaid(sums, false));
    expect(result.current.record).toMatchObject({ version: 3, paidAmount: 65, paymentMethod: "card" });
    rerender({ ...opened, version: 4, paidAmount: 70 });
    expect(result.current.record).toMatchObject({ version: 4, paidAmount: 70 });
  });

  // Regression: a payment reapplied over a change made elsewhere handed over its version, and the dialog's save then wrote over that change.
  it("keeps the version it knows after a payment reapplied over a change made elsewhere", () => {
    const { result } = renderHook(() => usePaidRecord(opened));
    act(() => result.current.onPaid(sums, true));
    expect(result.current.record).toMatchObject({ version: 1, paidAmount: 65 });
  });
});
