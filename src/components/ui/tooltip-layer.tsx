import * as React from "react";
import { createPortal } from "react-dom";

/**
 * The one tooltip. Any element carrying `data-tip="…"` gets it: after a short
 * rest of the pointer, or at once when the keyboard focuses it. `Button` sets
 * `data-tip` from the `aria-label` of an icon-only button, so those are named
 * for sighted people too without each one mounting a tooltip of its own (a
 * table has three per row). The text repeats the element's accessible name,
 * so the bubble itself is hidden from assistive technology.
 *
 * Mounted once, in App. It leaves on pointer-out, blur, press, scroll and Escape.
 */
const HOVER_DELAY_MS = 450;

type Tip = { text: string; x: number; y: number; above: boolean };

function place(target: Element): Tip | null {
  const text = target.getAttribute("data-tip");
  if (!text || !target.isConnected) return null;
  const rect = target.getBoundingClientRect();
  const above = rect.top > 44;
  // Kept off the window's edges; the bubble is centred on x.
  const x = Math.min(Math.max(rect.left + rect.width / 2, 72), window.innerWidth - 72);
  return { text, x, y: above ? rect.top - 6 : rect.bottom + 6, above };
}

function TooltipLayer() {
  const [tip, setTip] = React.useState<Tip | null>(null);

  React.useEffect(() => {
    let timer: number | undefined;
    let current: Element | null = null;

    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      setTip(null);
    };
    const show = (target: Element | null, delay: number) => {
      if (target === current) return;
      hide();
      if (!target) return;
      current = target;
      timer = window.setTimeout(() => setTip(place(target)), delay);
    };
    const tipTarget = (event: Event) =>
      event.target instanceof Element ? event.target.closest("[data-tip]") : null;

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      show(tipTarget(event), HOVER_DELAY_MS);
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = tipTarget(event);
      // Only keyboard focus: a click's focus must not pop the tip back up.
      show(target?.matches(":focus-visible") ? target : null, 0);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onPointerOver);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (!tip) return null;
  return createPortal(
    <div
      data-korvin-tip=""
      aria-hidden="true"
      className="pointer-events-none fixed z-[200]"
      style={{
        left: tip.x,
        top: tip.y,
        transform: `translate(-50%, ${tip.above ? "-100%" : "0"})`,
      }}
    >
      <div className="korvin-tip">{tip.text}</div>
    </div>,
    document.body,
  );
}

export { TooltipLayer };
