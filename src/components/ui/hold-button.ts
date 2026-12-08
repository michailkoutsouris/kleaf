import { useEffect, useRef, type ButtonHTMLAttributes, type PointerEvent } from "react";

import { t } from "@/lib/i18n";

// The one hold length: begin() hands it to the CSS fill as --hold-time.
export const HOLD_TIME = 2000;
const POINTER_SLOP = 10;

/**
 * Hold to confirm: a destructive action runs after the pointer, or Enter or
 * Space, has been held on its button for HOLD_TIME, so a stray click or key
 * press never deletes anything.
 *
 * The hold guards against slips of the hand, so it only asks for what a hand
 * does: a plain press from a mouse, a finger or a key is swallowed, but an
 * activation that comes with no press at all (a screen reader's "activate",
 * switch access, a script's click()) confirms at once. Those arrive as a click
 * whose `detail` is 0; a pointer's click counts its presses from 1.
 */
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
    button.style.setProperty("--hold-time", `${HOLD_TIME}ms`);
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
      // Space clicks a button on key up: the hold owns the key, so no click follows it.
      if (event.key === " ") event.preventDefault();
      if (event.key === active.current?.input) cancel();
    },
    onClickCapture: (event) => {
      // Our own click at the end of a hold, or an activation with no press behind it.
      if (completing.current || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
  return props;
}
