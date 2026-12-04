import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { holdToConfirm } from "@/test/hold-to-confirm";
import { HOLD_TIME } from "@/components/ui/hold-button";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const renderConfirm = ({ withAction = true } = {}) => {
  const onConfirm = vi.fn();
  render(
    <AlertDialog open onOpenChange={() => {}}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete item?</AlertDialogTitle>
          <AlertDialogDescription>Cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {withAction ? (
            <AlertDialogAction variant="destructive" onClick={onConfirm} />
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
  );
  return { onConfirm };
};

describe("AlertDialogContent default focus", () => {
  it("focuses the action button on open so it can be held from the keyboard", async () => {
    renderConfirm();
    const action = screen.getByRole("button", { name: "Hold to delete" });
    await waitFor(() => expect(action).toHaveFocus());
  });

  it("falls back to default focus when there is no action button", async () => {
    renderConfirm({ withAction: false });
    // Without an action (e.g. a blocked delete), focus must not throw and the
    // cancel button (Radix default: least destructive) receives focus.
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await waitFor(() => expect(cancel).toHaveFocus());
  });
});

describe("AlertDialog Enter routing", () => {
  it("ignores Enter when focus moved to the content itself (padding click)", async () => {
    const { onConfirm } = renderConfirm();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Hold to delete" })).toHaveFocus(),
    );

    // Clicking the alert's own padding focuses the content element (Radix
    // gives it tabindex=-1) — the auto-focused action loses focus.
    const content = document.querySelector<HTMLElement>(
      '[data-kleaf-dialog-content="true"]',
    );
    content!.focus();
    expect(content).toHaveFocus();

    fireEvent.keyDown(content!, { key: "Enter" });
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
    // The routed submit must NOT fire — a focused button keeps native Enter.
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
