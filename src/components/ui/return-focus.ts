import * as React from "react";

import { describeOpener, recentOpener, type Opener } from "@/lib/opener";

/**
 * Focus goes back to what opened a dialog when it closes. Radix returns it
 * only to a `Dialog.Trigger`, and our dialogs are opened by plain buttons
 * (a top-bar action, a row action), so without this focus fell to the page's
 * body. Call `remember` from `onOpenAutoFocus` (focus is still on the opener
 * then, unless it was rendered away) and `restore` from `onCloseAutoFocus`.
 */
export function useReturnFocus() {
  const opener = React.useRef<Pick<Opener, "node" | "rowId" | "label" | "standIn"> | null>(null);
  const remember = React.useCallback(() => {
    const active = document.activeElement;
    // Focus is still on the opener, unless it was rendered away: then the last press names it.
    if (active instanceof HTMLElement && active !== document.body) opener.current = describeOpener(active);
    else opener.current = recentOpener();
  }, []);
  const restore = React.useCallback((event: Event) => {
    const saved = opener.current;
    opener.current = null;
    if (!saved) return;
    // A table renders its rows' buttons again: find the same button in the same row.
    const target = saved.node?.isConnected
      ? saved.node
      : saved.rowId && saved.label
        ? document.querySelector<HTMLElement>(
            `tr[data-row-id="${CSS.escape(saved.rowId)}"] [aria-label="${CSS.escape(saved.label)}"]`,
          )
        : saved.standIn
          ? document.querySelector<HTMLElement>(saved.standIn)
          : null;
    // Gone (a menu item, a row that was deleted): leave it to Radix.
    if (!target) return;
    event.preventDefault();
    target.focus();
  }, []);
  return { remember, restore };
}
