import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useStatusChange } from "@/hooks/use-status-change";
import { defineVocabulary } from "@/lib/vocabulary";
import type { StatusMachine } from "@/shared/vocabulary";

const toastSpy = vi.fn();
vi.mock("@/lib/toast", () => ({ toast: (...args: unknown[]) => toastSpy(...args) }));

type Status = "open" | "done" | "billed" | "closed";
type Row = { id: string; status: Status };
const STATUS = defineVocabulary<Status>({ open: { label: "Open" }, done: { label: "Done" }, billed: { label: "Billed" }, closed: { label: "Closed" } });
const MACHINE: StatusMachine<Status> = {
  starts: ["open"],
  moves: { open: ["closed"], done: ["closed"], billed: [], closed: ["open"] },
  actions: { done: "finish", billed: "bill" },
};
const rowId = (row: Row) => row.id;
const rowStatus = (row: Row) => row.status;
const ROW: Row = { id: "R-1", status: "open" };

const setup = (actions: Record<string, (row: Row) => Promise<unknown> | void>) => {
  const save = vi.fn(async () => {});
  const { result } = renderHook(() =>
    useStatusChange({ rowId, status: rowStatus, vocabulary: STATUS, machine: MACHINE, save, actions, saved: () => ({ title: "Saved", description: "" }) }),
  );
  return { save, result };
};

describe("useStatusChange", () => {
  beforeEach(() => toastSpy.mockClear());

  it("saves a plain move and confirms it", async () => {
    const { save, result } = setup({});
    await act(() => result.current.change(ROW, "closed"));
    expect(save).toHaveBeenCalledWith(ROW, "closed");
    expect(toastSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "Saved" }));
  });

  it("runs the action a status needs, and leaves a dialog's action to confirm itself", async () => {
    const finish = vi.fn(async () => {});
    const bill = vi.fn();
    const { save, result } = setup({ finish, bill });
    await act(() => result.current.change(ROW, "done"));
    expect(finish).toHaveBeenCalledWith(ROW);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    await act(() => result.current.change(ROW, "billed"));
    expect(bill).toHaveBeenCalledWith(ROW);
    expect(toastSpy).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
  });

  it("offers an action's status only when the menu runs that action", () => {
    const { result } = setup({ finish: async () => {} });
    const disabled = result.current.options(ROW).filter((option) => option.disabled).map((option) => option.value);
    expect(disabled).toEqual(["billed"]);
  });
});
