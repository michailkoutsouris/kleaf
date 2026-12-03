import { useEffect, useRef, type ButtonHTMLAttributes, type PointerEvent } from "react";

import { t } from "@/lib/i18n";

export const HOLD_TIME = 2000;
const POINTER_SLOP = 10;

/** React Bits HoldButton gesture, adapted to the shared Button and Radix slots. */
export function useHoldButton(enabled: boolean, disabled = false) {
  const active = useRef<{ button: HTMLButtonElement; input: number | string; timer: number }>();
  const completing = useRef(false);

  function cancel() {
    if (!active.current) return;
    window.clearTimeout(active.current.timer);
    delete active.current.button.dataset.holdPhase;
    active.current = undefined;
  }

  useEffect(() => {
    if (!enabled || disabled) return;
    const visibilityChanged = () => { if (document.hidden) cancel(); };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [enabled, disabled]);

  function begin(button: HTMLButtonElement, input: number | string) {
    if (active.current || disabled || button.disabled) return false;
    button.dataset.holdPhase = "holding";
    const timer = window.setTimeout(() => {
      cancel();
      if (!button.isConnected || button.disabled || button.closest(
        '[data-state="closed"]:is([role="dialog"], [role="alertdialog"])',
      )) return;
      completing.current = true;
      try {
        button.click();
      } finally {
        completing.current = false;
      }
    }, HOLD_TIME);
    active.current = { button, input, timer };
    return true;
  }

  function endPointer(event: PointerEvent<HTMLButtonElement>) {
    if (active.current?.input === event.pointerId) cancel();
  }

  if (!enabled) return {};
  const hint = t("Press and hold to confirm");
  const props: ButtonHTMLAttributes<HTMLButtonElement> & { "data-hold-action": string } = {
    "data-hold-action": "",
    "aria-description": hint,
    onPointerDownCapture: (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      if (!begin(event.currentTarget, event.pointerId)) return;
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        // A pointer can be gone before the browser grants capture.
      }
    },
    onPointerMoveCapture: (event) => {
      if (active.current?.input !== event.pointerId) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (
        event.clientX < bounds.left - POINTER_SLOP ||
        event.clientX > bounds.right + POINTER_SLOP ||
        event.clientY < bounds.top - POINTER_SLOP ||
        event.clientY > bounds.bottom + POINTER_SLOP
      ) cancel();
    },
    onPointerUpCapture: endPointer,
    onPointerCancelCapture: endPointer,
    onLostPointerCapture: endPointer,
    onPointerLeave: (event) => {
      if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) endPointer(event);
    },
    onBlurCapture: cancel,
    onKeyDownCapture: (event) => {
      if (event.key === "Escape") cancel();
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) begin(event.currentTarget, event.key);
    },
    onKeyUpCapture: (event) => {
      if (event.key === active.current?.input) cancel();
    },
    onClickCapture: (event) => {
      if (completing.current) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
  return props;
}
