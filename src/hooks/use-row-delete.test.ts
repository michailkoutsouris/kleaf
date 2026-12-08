import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useRowDelete } from "@/hooks/use-row-delete";
import { setLanguage } from "@/lib/i18n";

const toastSpy = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

interface Row {
  publicId: string;
  name: string;
}

const rows: Row[] = [{ publicId: "CUS-1", name: "Alpha" }];

describe("useRowDelete", () => {
  beforeEach(() => {
    setLanguage("en");
    toastSpy.mockReset();
  });

  it("dims the row while it goes, passes cascade, and asks the server what depends on a guarded row", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useRowDelete(rows, remove, { name: (row) => row.name, entityType: "customer" }),
    );

    act(() => result.current.ask(rows[0]));
    expect(result.current.dialogProps).toMatchObject({ open: true, itemName: "Alpha", entityId: "CUS-1" });

    await act(() => result.current.dialogProps.onConfirm({ cascade: true }));
    expect(remove).toHaveBeenCalledWith(rows[0], { cascade: true });
    expect(result.current.pendingRowIds.has("CUS-1")).toBe(true);
    expect(result.current.dialogProps.open).toBe(false);
    expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "Deleted", description: "Alpha" }));
  });

  it("brings the row back and says the server's reason when the delete is refused", async () => {
    const remove = vi.fn().mockRejectedValue(new Error("Linked sales exist"));
    const { result } = renderHook(() => useRowDelete(rows, remove));

    act(() => result.current.ask(rows[0]));
    await act(() => result.current.dialogProps.onConfirm({ cascade: false }));

    expect(result.current.pendingRowIds.size).toBe(0);
    expect(result.current.dialogProps.open).toBe(true);
    expect(toastSpy).toHaveBeenCalledWith(
      expect.objectContaining({ description: "Linked sales exist", variant: "destructive" }),
    );
  });

  it("forgets the dimmed row once the list is read again", async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(({ list }) => useRowDelete(list, remove), {
      initialProps: { list: rows },
    });

    act(() => result.current.ask(rows[0]));
    await act(() => result.current.dialogProps.onConfirm({ cascade: false }));
    expect(result.current.pendingRowIds.size).toBe(1);

    rerender({ list: [] });
    expect(result.current.pendingRowIds.size).toBe(0);
  });
});
