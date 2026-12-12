import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useDialogTarget } from "./use-dialog-target";

describe("useDialogTarget", () => {
  it("opens on a new record or a record to edit, and keeps the record while it closes", () => {
    const { result } = renderHook(() => useDialogTarget<{ id: string }>());
    expect(result.current.open).toBe(false);

    act(() => result.current.openEdit({ id: "a" }));
    expect(result.current).toMatchObject({ open: true, record: { id: "a" } });

    // The dialog animates out still showing the record it was on.
    act(() => result.current.close());
    expect(result.current).toMatchObject({ open: false, record: { id: "a" } });

    act(() => result.current.openNew());
    expect(result.current.open).toBe(true);
    expect(result.current.record).toBeUndefined();
  });
});
