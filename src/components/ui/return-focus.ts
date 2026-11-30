import * as React from "react";

type Opener = { node: HTMLElement; rowId?: string; label?: string };

const openerOf = (node: HTMLElement): Opener => ({
  node,
  rowId: node.closest<HTMLElement>("tr[data-row-id]")?.dataset.rowId,
  label: node.getAttribute("aria-label") ?? undefined,
});

// What was last pressed. A row's buttons are often rendered again in the same
// update that opens the dialog, so by the time the dialog mounts the pressed
// button may already be gone from the page: its row and name are kept here.
let lastPressed: (Opener & { at: number }) | null = null;
const RECENT_MS = 800;

if (typeof window !== "undefined") {
  const note = (node: Element | null) => {
    if (node instanceof HTMLElement && node !== document.body) lastPressed = { ...openerOf(node), at: Date.now() };
  };
  window.addEventListener(
    "pointerdown",
    (event) => note((event.target as Element | null)?.closest?.("button, a, [role='button'], [tabindex]") ?? null),
    { capture: true, passive: true },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" || event.key === " ") note(document.activeElement);
    },
    { capture: true, passive: true },
  );
}

/**
 * Focus goes back to what opened a dialog when it closes. Radix returns it
 * only to a `Dialog.Trigger`, and our dialogs are opened by plain buttons
 * (a top-bar action, a row action), so without this focus fell to the page's
 * body. Call `remember` from `onOpenAutoFocus` (focus is still on the opener
 * then, unless it was rendered away) and `restore` from `onCloseAutoFocus`.
 */
export function useReturnFocus() {
  const opener = React.useRef<Opener | null>(null);
  const remember = React.useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) opener.current = openerOf(active);
    else opener.current = lastPressed && Date.now() - lastPressed.at < RECENT_MS ? lastPressed : null;
  }, []);
  const restore = React.useCallback((event: Event) => {
    const saved = opener.current;
    opener.current = null;
    if (!saved) return;
    // A table renders its rows' buttons again: find the same button in the same row.
    const target = saved.node.isConnected
      ? saved.node
      : saved.rowId && saved.label
        ? document.querySelector<HTMLElement>(
            `tr[data-row-id="${CSS.escape(saved.rowId)}"] [aria-label="${CSS.escape(saved.label)}"]`,
          )
        : null;
    // Gone (a menu item, a row that was deleted): leave it to Radix.
    if (!target) return;
    event.preventDefault();
    target.focus();
  }, []);
  return { remember, restore };
}
