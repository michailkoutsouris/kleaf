// What opened the surface that is mounting now: the control last pressed (by
// pointer, or Enter/Space on the focused element) and where it was. Dialogs
// read it to start toward their opener (lib/opened-from.ts) and to give focus
// back to it on close (ui/return-focus.ts). One pair of window listeners and
// one time window serve both.

export type Opener = {
  /** The pressed control, when it was a button, link or focusable element. */
  node?: HTMLElement;
  /** Its table row's id and its accessible name: a row's buttons are often rendered again in the update that opens the dialog, and these find the same button again. */
  rowId?: string;
  label?: string;
  /** A selector of the control that takes the focus back once this one has left the page (`data-return-focus`). */
  standIn?: string;
  /** The point pressed, or the centre of the control Enter was pressed on. */
  x: number;
  y: number;
};

/** How recent a press must be to count as what opened the surface. */
const RECENT_MS = 800;

let last: (Opener & { at: number }) | null = null;

/** The node with the row and name that find it again after a re-render. */
export const describeOpener = (node: HTMLElement) => ({
  node,
  rowId: node.closest<HTMLElement>("tr[data-row-id]")?.dataset.rowId,
  label: node.getAttribute("aria-label") ?? undefined,
  standIn: node.dataset.returnFocus,
});

const control = (node: Element | null) =>
  node instanceof HTMLElement && node !== document.body ? describeOpener(node) : {};

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (event) => {
      const node = (event.target as Element | null)?.closest?.("button, a, [role='button'], [tabindex]") ?? null;
      last = { ...control(node), x: event.clientX, y: event.clientY, at: Date.now() };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const node = document.activeElement;
      const rect = (node as HTMLElement | null)?.getBoundingClientRect?.();
      if (rect) last = { ...control(node), x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, at: Date.now() };
    },
    { capture: true, passive: true },
  );
}

/** The last press, while it is recent enough to be what opened a surface mounting now. */
export function recentOpener(): Opener | null {
  return last && Date.now() - last.at <= RECENT_MS ? last : null;
}
