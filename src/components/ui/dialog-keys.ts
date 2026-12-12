import * as React from "react";

/**
 * The keyboard engine every dialog shares. Escape belongs to Radix: it closes
 * the topmost layer (an open list or calendar first, then the dialog), which
 * runs the dialog's onClose. Enter presses the pane's submit button, the one
 * its FormDialogFooter registered (`type="submit"`), so a key and a click run
 * the same handler.
 *
 * One window listener serves every open pane, so Enter works wherever focus
 * is: in a pane, or lost to <body> after an outside click or a pane swap. It
 * goes to the pane that holds focus, else to the front pane (the last opened).
 */

interface Pane {
  element: HTMLElement;
  submit: HTMLButtonElement | null;
}

/** Open panes, oldest first: the last is the front dialog. */
const panes: Pane[] = [];

/** The front dialog pane (the last opened), or null when no dialog is open. */
export const frontPane = (): HTMLElement | null => panes.at(-1)?.element ?? null;

/** True while any dialog, confirmation or sidecar pane is open: the page's own shortcuts stand down. */
export const isDialogOpen = (): boolean => panes.length > 0;

/** Every Radix popper (Select list, Popover, calendar, combobox) mounts in this wrapper at <body>. */
const FLOATING_LAYER = "[data-radix-popper-content-wrapper]";

/** A popper is open, or the key came from one: a Select removes its list before the key reaches window. */
const inFloatingLayer = (target: Element | null) =>
  Boolean(document.querySelector(FLOATING_LAYER) || target?.closest(FLOATING_LAYER));

/** Controls that keep their own Enter: multi-line text, buttons and links, native selects, comboboxes, rich editors. */
const ownsEnter = (target: HTMLElement) =>
  ["TEXTAREA", "BUTTON", "A", "SELECT"].includes(target.tagName) ||
  target.isContentEditable ||
  Boolean(target.closest("[cmdk-input], [role='combobox'], [aria-autocomplete]"));

function onWindowKeyDown(event: KeyboardEvent) {
  if (event.key !== "Enter" || panes.length === 0) return;
  // A control that handled Enter itself (a sub-editor's own add row) prevents it.
  if (event.defaultPrevented || event.isComposing) return;
  if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
  const target =
    event.target instanceof HTMLElement && event.target !== document.body && event.target !== document.documentElement
      ? event.target
      : null;
  if (target && ownsEnter(target)) return;
  if (inFloatingLayer(target)) return;

  let pane = panes[panes.length - 1];
  for (let index = panes.length - 1; index >= 0; index -= 1) {
    if (target && panes[index].element.contains(target)) {
      pane = panes[index];
      break;
    }
  }
  const submit = pane.submit;
  if (!submit || submit.disabled || !submit.isConnected) return;
  event.preventDefault();
  submit.click();
}

if (typeof window !== "undefined") {
  window.addEventListener("keydown", onWindowKeyDown);
}

export interface DialogPaneApi {
  /** The footer's submit button, which Enter presses (FormDialogFooter registers it). */
  setSubmit: (button: HTMLButtonElement | null) => void;
}

/** The pane around: FormDialogFooter registers its submit button with it. */
export const DialogPaneContext = React.createContext<DialogPaneApi | null>(null);

/**
 * Registers a dialog pane with the keyboard engine while it is open. The
 * returned api goes into DialogPaneContext for the pane's footer.
 */
export function useDialogPane(element: HTMLElement | null, open: boolean): DialogPaneApi {
  const pane = React.useRef<Pane | null>(null);
  const submit = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!element || !open) return;
    const entry: Pane = { element, submit: submit.current };
    pane.current = entry;
    panes.push(entry);
    return () => {
      pane.current = null;
      const index = panes.indexOf(entry);
      if (index !== -1) panes.splice(index, 1);
    };
  }, [element, open]);

  return React.useMemo(
    () => ({
      setSubmit: (button) => {
        submit.current = button;
        if (pane.current) pane.current.submit = button;
      },
    }),
    [],
  );
}
