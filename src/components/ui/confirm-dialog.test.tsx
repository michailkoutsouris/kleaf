import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { HOLD_TIME } from "@/components/ui/hold-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TrashIcon } from "@/components/ui/phosphor-icons";

const renderConfirm = ({ withAction = true } = {}) => {
  const onConfirm = vi.fn();
  render(
    <ConfirmDialog
      open
      onClose={() => {}}
      title="Delete item?"
      description="It moves to History."
      destructive
      confirmLabel="Hold to delete"
      confirmIcon={<TrashIcon />}
      onConfirm={withAction ? onConfirm : undefined}
    />,
  );
  return { onConfirm };
};

describe("ConfirmDialog default focus", () => {
  it("focuses the action button on open so it can be held from the keyboard", async () => {
    renderConfirm();
    const action = screen.getByRole("button", { name: "Hold to delete" });
    await waitFor(() => expect(action).toHaveFocus());
  });

  it("falls back to default focus when there is no action button", async () => {
    renderConfirm({ withAction: false });
    // Without an action (a blocked delete), Cancel receives focus.
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await waitFor(() => expect(cancel).toHaveFocus());
  });
});

describe("ConfirmDialog Enter routing", () => {
  it("ignores Enter when focus moved to the content itself (padding click)", async () => {
    const { onConfirm } = renderConfirm();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Hold to delete" })).toHaveFocus(),
    );

    // Clicking the dialog's own padding focuses the content element (Radix
    // gives it tabindex=-1) — the auto-focused action loses focus.
    const content = screen.getByRole("alertdialog");
    content.focus();
    expect(content).toHaveFocus();

    fireEvent.keyDown(content, { key: "Enter" });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("ignores Enter when focus was lost to <body> (overlay click)", async () => {
    const { onConfirm } = renderConfirm();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Hold to delete" })).toHaveFocus(),
    );
    (document.activeElement as HTMLElement | null)?.blur?.();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("keeps Enter = cancel while the Cancel button is focused", async () => {
    const { onConfirm } = renderConfirm();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.focus();

    fireEvent.keyDown(cancel, { key: "Enter" });
    // A focused button keeps native Enter; the hold action does not run.
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

it("requires a complete hold and leaves cancellation available", async () => {
  const { onConfirm } = renderConfirm();
  const action = screen.getByRole("button", { name: "Hold to delete" });
  expect(screen.queryByRole("button", { name: "Close dialog" })).not.toBeInTheDocument();
  // A plain press from a pointer (a click that counts a press) does nothing.
  fireEvent.click(action, { detail: 1 });

  vi.useFakeTimers();
  try {
    fireEvent.keyDown(action, { key: "Enter" });
    act(() => vi.advanceTimersByTime(HOLD_TIME - 100));
    fireEvent.keyUp(action, { key: "Enter" });
    act(() => vi.advanceTimersByTime(200));
  } finally {
    vi.useRealTimers();
  }
  expect(onConfirm).not.toHaveBeenCalled();

  await holdToConfirm(action);
  expect(onConfirm).toHaveBeenCalledTimes(1);
});
