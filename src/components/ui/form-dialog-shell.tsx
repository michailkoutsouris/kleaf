import * as React from "react";
import type { HTMLAttributes, KeyboardEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogDismissButton,
  DialogFooter,
  DialogHeader,
  DialogScrollBody,
  DialogTitle,
  isInteractionInFloatingLayer,
  restoreDialogFocus,
  useFrozenWhileClosing,
} from "@/components/ui/dialog";
import { useInSidecarLayout } from "@/components/ui/dialog-sidecar";
import { Separator } from "@/components/ui/separator";
import { holdsPrices, noteDiscreetModeBlocked } from "@/lib/discreet-mode";
import { useDiscreet } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const ConfirmationDialogContext = React.createContext(false);

interface FormDialogShellProps {
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  contentClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  scrollBody?: boolean;
  /** Allow closing by clicking outside / pressing Escape. Add/edit forms keep
   *  this false so the only way out is the Cancel/Close button (avoids losing a
   *  half-filled form to a stray click). */
  allowDismiss?: boolean;
  confirmation?: boolean;
  /** Shows a document, or prices that are not on screen when it opens: discreet mode keeps it closed. A dialog that shows an amount or a price field is kept closed without this. */
  sensitive?: boolean;
}

// ── Keyboard: Enter submits, Escape cancels ─────────────────────────────────
// Two delivery paths share one core (`performDialogKey`):
//   1. A React onKeyDown on each pane — fires while focus is INSIDE the pane;
//      naturally scoped, so side-by-side sidecar panes never double-handle.
//   2. A window-level fallback per pane — fires when focus has been lost to
//      `<body>` (outside click, a pane swap unmounting the focused element, …)
//      and routes the key to the TOPMOST open pane. Without it, a dialog that
//      stays open after an outside click goes keyboard-dead.
// Both drive the footer's Cancel / submit buttons (tagged by
// `FormDialogFooter`) rather than the form directly, so the same click
// handlers run whether triggered by mouse or keyboard.
const CANCEL_VARIANTS = new Set(["outline", "secondary", "ghost"]);

/**
 * Stamp for native key events a dialog handler already acted on. Acting can
 * unmount the pane SYNCHRONOUSLY (React 18 flushes discrete updates inside the
 * click) while the same keydown keeps bubbling to window — without the stamp,
 * the fallback would re-evaluate the changed DOM ("focus lost, front pane is
 * now the one behind") and act a second time, e.g. one Escape closing both
 * sidecar panes.
 */
const DIALOG_KEY_HANDLED = Symbol("kleafDialogKeyHandled");
type StampableEvent = { [DIALOG_KEY_HANDLED]?: boolean };

type DialogKeyEvent = Pick<
  globalThis.KeyboardEvent,
  "key" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "preventDefault"
>;

const POPPER = "[data-radix-popper-content-wrapper]";

/** A popper is open, or the key came from one: a Select removes its list before this runs, so the open check alone misses it. */
const inPopper = (target: HTMLElement | null) =>
  Boolean(document.querySelector(POPPER) || target?.closest(POPPER));

/** Returns true when it acted (clicked a cancel/submit button). */
const performDialogKey = (
  root: HTMLElement,
  allowDismiss: boolean,
  event: DialogKeyEvent,
  // The element the key event originated from (null when focus was lost).
  target: HTMLElement | null,
  isComposing: boolean,
): boolean => {
  // (Deliberately NOT checking `defaultPrevented`: Radix's own Escape handler
  // preventDefaults first to block its close, which must not stop us.)
  if (event.key === "Escape") {
    // Dismissable dialogs let Radix close on Escape; locked forms route Escape
    // through their Cancel/Close button so the same teardown runs.
    if (allowDismiss) return false;
    // An open dropdown/popover/date-picker owns Escape — it closes just the
    // popper. Without this, one Escape would close both the popper AND the
    // dialog. (Every popper portals into this wrapper — verified.)
    if (inPopper(target)) {
      return false;
    }
    const cancel = root.querySelector<HTMLElement>("[data-dialog-cancel]");
    if (cancel) {
      event.preventDefault();
      cancel.click();
      return true;
    }
    return false;
  }

  if (event.key !== "Enter") return false;
  if (
    event.shiftKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    isComposing
  ) {
    return false;
  }

  if (target) {
    const tag = target.tagName;
    // Let multi-line inputs, buttons/links, native selects and rich editors
    // keep their own Enter behaviour.
    if (
      tag === "TEXTAREA" ||
      tag === "BUTTON" ||
      tag === "A" ||
      tag === "SELECT" ||
      target.isContentEditable
    ) {
      return false;
    }
    if (target.closest("[cmdk-input], [role='combobox'], [aria-autocomplete]")) {
      return false;
    }
  }
  // A searchable dropdown / select / date popover is open — Enter belongs to it.
  if (inPopper(target)) {
    return false;
  }

  const submit = root.querySelector<HTMLButtonElement>(
    "[data-dialog-submit]:not([disabled])",
  );
  if (submit) {
    // Prevent a native implicit form submit so the click is the single path.
    event.preventDefault();
    submit.click();
    return true;
  }
  return false;
};

const handleDialogKeyDown = (
  event: KeyboardEvent<HTMLElement>,
  allowDismiss: boolean,
) => {
  const acted = performDialogKey(
    event.currentTarget,
    allowDismiss,
    event,
    event.target as HTMLElement,
    event.nativeEvent.isComposing,
  );
  if (acted) {
    // Mark the NATIVE event (the object the window fallback later receives) so
    // the same keydown can't be handled twice as it keeps bubbling.
    (event.nativeEvent as StampableEvent)[DIALOG_KEY_HANDLED] = true;
  }
};

/**
 * Universal keyboard fallback: while a dialog is open, Escape/Enter must work
 * no matter which invisible element happens to hold focus. The partition is
 * airtight by construction — every possible focus location is either
 *
 *   INSIDE a dialog pane → that pane's own onKeyDown owns the key (it sees the
 *   event bubble through it, with full target-aware rules), so the fallback
 *   stays quiet; or
 *
 *   ANYWHERE ELSE (the sidecar's container div, the overlay, `<body>` after an
 *   outside click, a pane-swap that unmounted the focused button, …) → the
 *   fallback routes the key to the topmost open pane.
 *
 * Details that keep this safe:
 * - The "inside a pane" check is UNFILTERED by open-state, so a pane mid exit
 *   animation (a closing nested confirm with focus still on its button) still
 *   owns its keys and a rapid second Enter cannot leak to the form beneath it.
 * - The routing list takes `[data-state="open"]` panes NOT inside a closing
 *   ancestor (the sidecar host pane hardcodes its state and stays mounted
 *   while the sidecar Content animates out).
 * - DOM order encodes priority: the sidecar's secondary pane follows the host,
 *   and nested confirmations portal after everything — "last pane wins" always
 *   targets what the user perceives as the front dialog.
 * - The real activeElement is passed as `target`, so the BUTTON/A/TEXTAREA
 *   guards still apply (e.g. focus on the sidecar edge-arrow buttons or a
 *   toast action must not trigger a submit).
 */
const useDialogKeyFallback = (
  ref: React.RefObject<HTMLElement | null>,
  allowDismiss: boolean,
) => {
  React.useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Enter") return;
      // A pane handler already acted on this very event earlier in its
      // propagation (and may have synchronously unmounted that pane) — the
      // world the checks below would see has changed mid-event. Never act twice.
      if ((event as StampableEvent)[DIALOG_KEY_HANDLED]) return;

      const active =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body &&
        document.activeElement !== document.documentElement
          ? document.activeElement
          : null;
      // Focus is inside some dialog pane (any state) — that pane owns the key.
      if (active?.closest('[data-kleaf-dialog-content="true"]')) return;
      // The key came from a popper (a Select's list) that took itself and the focus away on the way up.
      if (inPopper(event.target instanceof HTMLElement ? event.target : null)) return;

      const root = ref.current;
      if (!root) return;
      const panes = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-kleaf-dialog-content="true"][data-state="open"]',
        ),
      ).filter((pane) => !pane.closest('[data-state="closed"]'));
      if (panes[panes.length - 1] !== root) return;

      const acted = performDialogKey(
        root,
        allowDismiss,
        event,
        active,
        event.isComposing,
      );
      if (acted) {
        (event as StampableEvent)[DIALOG_KEY_HANDLED] = true;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ref, allowDismiss]);
};

/** How long a dialog's content must stay put before discreet mode shows it, and the longest it waits. */
const DISCREET_SETTLE_MS = 80;
const DISCREET_MAX_WAIT_MS = 800;

/**
 * Discreet mode (docs/discreet-mode.md): a dialog that shows a document, an amount or a price
 * field closes before it is painted, and a notice says why. It is told by what the dialog holds
 * (holdsPrices), so a new dialog needs nothing. While discreet mode is on, a dialog is drawn
 * see-through until its content has settled (a record that loads brings its amounts a moment
 * later), so one that closes is never seen, its overlay and quick-add buttons included.
 */
const useDiscreetGuard = (root: HTMLElement | null, sensitive: boolean) => {
  const discreet = useDiscreet();
  React.useLayoutEffect(() => {
    if (!discreet || !root) return;
    // A related dialog beside a host hides only itself; any other dialog its whole layer.
    const layer = root.closest(".kleaf-sidecar-pane") ? [root] : [root.closest<HTMLElement>("[data-dialog-overlay]") ?? root];
    const overlay = layer[0].previousElementSibling;
    if (overlay instanceof HTMLElement && overlay.hasAttribute("data-dialog-overlay")) layer.push(overlay);
    // Opacity, not visibility, so the dialog can still take focus as it opens; important, so the opening animation cannot override it.
    // Revealing puts back what was there (Radix sets pointer-events: auto inline on a modal layer), unless something replaced ours since.
    const hidden = { opacity: "0", "pointer-events": "none" } as const;
    const saved = layer.map((el) => ({ opacity: el.style.opacity, "pointer-events": el.style.pointerEvents }));
    const show = (visible: boolean) => {
      layer.forEach((el, index) => {
        for (const prop of ["opacity", "pointer-events"] as const) {
          if (!visible) el.style.setProperty(prop, hidden[prop], "important");
          else if (el.style.getPropertyPriority(prop) === "important") el.style.setProperty(prop, saved[index][prop]);
        }
      });
    };
    let closed = false;
    let shown = false;
    let settle = 0;
    const reveal = () => {
      if (closed || shown) return;
      shown = true;
      show(true);
    };
    const check = () => {
      if (closed) return;
      if (sensitive || holdsPrices(root)) {
        // Its own Cancel, so the dialog's teardown runs; else the corner button, which closes the dialog itself.
        const close = root.querySelector<HTMLElement>("[data-dialog-cancel]") ?? root.querySelector<HTMLElement>(".kleaf-dialog-dismiss");
        if (!close) return reveal(); // nothing closes it: its amounts stay hidden, and its price fields are sealed (MoneyInput)
        closed = true;
        show(false);
        noteDiscreetModeBlocked();
        close.click();
        return;
      }
      if (shown || root.querySelector('[aria-busy="true"]')) return;
      window.clearTimeout(settle);
      settle = window.setTimeout(reveal, DISCREET_SETTLE_MS);
    };
    show(false);
    check();
    const fallback = window.setTimeout(reveal, DISCREET_MAX_WAIT_MS);
    const observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(settle);
      window.clearTimeout(fallback);
      if (!closed) show(true);
    };
  }, [discreet, root, sensitive]);
};

type FooterChild = React.ReactElement<{
  variant?: string;
  holdToConfirm?: boolean;
  children?: ReactNode;
}>;

const isCancelLike = (child: FooterChild): boolean => {
  if (child.type === DialogClose) return true;
  if (child.type !== Button) return false;
  const variant = child.props.variant;
  return variant ? CANCEL_VARIANTS.has(variant) : false;
};

const isPrimaryLike = (child: FooterChild): boolean => {
  if (child.type !== Button || child.props.holdToConfirm) return false;
  const variant = child.props.variant;
  return variant === undefined || variant === "default";
};

const markFooterButton = (
  child: FooterChild,
  dataAttr: "data-dialog-cancel" | "data-dialog-submit",
): FooterChild => {
  // Mark the actual button when it is wrapped in DialogClose.
  if (child.type === DialogClose) {
    const inner = React.Children.only(child.props.children) as FooterChild;
    return React.cloneElement(child, undefined, markFooterButton(inner, dataAttr));
  }
  return React.cloneElement(child, { [dataAttr]: "" });
};

const enhanceFooterChildren = (children: ReactNode): ReactNode => {
  const items = React.Children.toArray(children);
  let cancelIndex = -1;
  let outlineIndex = -1;
  let submitIndex = -1;
  items.forEach((child, index) => {
    if (!React.isValidElement(child)) return;
    const el = child as FooterChild;
    if (cancelIndex === -1 && isCancelLike(el)) cancelIndex = index;
    if (outlineIndex === -1 && (el.type === DialogClose || el.props.variant === "outline")) outlineIndex = index;
    if (isPrimaryLike(el)) submitIndex = index; // last primary action wins
  });
  // Cancel is the outline button when there is one: a ghost button before it is
  // the footer's leading destructive action (Delete), which Escape must not press.
  if (outlineIndex !== -1) cancelIndex = outlineIndex;

  if (cancelIndex === -1 && submitIndex === -1) return children;

  return items.map((child, index) => {
    if (!React.isValidElement(child)) return child;
    const el = child as FooterChild;
    if (index === submitIndex) {
      return markFooterButton(el, "data-dialog-submit");
    }
    if (index === cancelIndex) {
      return markFooterButton(el, "data-dialog-cancel");
    }
    return child;
  });
};

const FormDialogShell = ({
  title,
  description,
  children,
  contentClassName,
  headerClassName,
  bodyClassName,
  scrollBody = true,
  allowDismiss = false,
  confirmation = false,
  sensitive = false,
}: FormDialogShellProps) => {
  const sidecar = useInSidecarLayout();
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  // The pane as state too: a standalone dialog's node arrives a render late (it is in a portal).
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  const attachContent = React.useCallback((node: HTMLDivElement | null) => {
    contentRef.current = node;
    setContent(node);
  }, []);
  useDiscreetGuard(content, sensitive);

  // Keyboard-routing nuance: for allowDismiss dialogs the Escape branch defers
  // to Radix's own close — but a sidecar HOST hard-blocks Radix Escape (a
  // Root-level dismiss would tear down every pane at once). So inside a
  // sidecar, Escape must always route through THIS pane's Cancel/Close button
  // (host Close closes the dialog, a secondary's Cancel closes just its pane),
  // regardless of allowDismiss. Standalone dialogs keep the Radix path.
  const keyboardAllowDismiss = allowDismiss && !sidecar;

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) =>
    handleDialogKeyDown(event, keyboardAllowDismiss);

  // Keep Escape/Enter working even when focus fell to <body> (outside click,
  // sidecar pane swap). Routes to this pane only while it is the front dialog.
  useDialogKeyFallback(contentRef, keyboardAllowDismiss);

  const inner = useFrozenWhileClosing(
    <ConfirmationDialogContext.Provider value={confirmation}>
      {title ? (
        <>
          <DialogHeader className={headerClassName}>
            <DialogTitle>
              {title}
            </DialogTitle>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : (
              <DialogDescription className="sr-only">
                {t("Dialog")}
              </DialogDescription>
            )}
          </DialogHeader>
          <Separator className="flex-shrink-0" />
        </>
      ) : null}
      {scrollBody ? (
        <DialogScrollBody
          className={cn("flex min-h-0 flex-1 flex-col", bodyClassName)}
        >
          {children}
        </DialogScrollBody>
      ) : (
        <div className={cn("flex flex-col", bodyClassName)}>{children}</div>
      )}
    </ConfirmationDialogContext.Provider>,
  );

  // Inside a sidecar, render as its OWN dialog card "pane" (same card chrome as
  // a standalone dialog) so the host and the related dialog read as two distinct
  // dialogs floating on the blur — only the quick-add buttons float chrome-less.
  // The sidecar host owns the single Radix portal/overlay/focus scope. The pane
  // keeps its own width (via `contentClassName`) when shown alone, and narrows
  // when a second dialog is open beside it so both fit side by side. Standalone
  // (not in a sidecar), render the normal centered modal — unaffected.
  if (sidecar) {
    return (
      <div
        ref={attachContent}
        data-kleaf-dialog-content="true"
        data-state="open"
        // Focusable (not tabbable) so the sidecar host can pull focus back into
        // this pane after an outside click, keeping its key handling alive.
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cn(
          // Same card chrome + spacing (gap-4) as a standalone dialog so the
          // panes look identical to the originals.
          // Capped to the viewport with its own inner scroll (original vertical
          // behaviour) — the `-2rem`/`-3rem` accounts for the host overlay's
          // p-4/sm:p-6 padding (which gives the shadow room) so the card + its
          // padding still fit the screen without a second, page-level scrollbar.
          "kleaf-scrollbar-hidden relative flex flex-col gap-4 overflow-hidden outline-none overscroll-contain kleaf-dialog-surface p-5 w-[calc(100vw-2rem)] max-h-[calc(100dvh_-_2rem_-_var(--sidecar-strip-h,0px))] sm:max-h-[calc(100dvh_-_3rem_-_var(--sidecar-strip-h,0px))]",
          // Each dialog keeps its ORIGINAL size (its own contentClassName) even
          // as a sidecar pane. When a second pane opens beside it and the two
          // don't fit, the host overlay scrolls horizontally (desktop); on
          // mobile they stack, so no horizontal scroll.
          contentClassName,
        )}
      >
        {inner}
        {!confirmation ? (
          <DialogDismissButton onClick={() => {
            contentRef.current?.querySelector<HTMLButtonElement>("[data-dialog-cancel]")?.click();
          }} />
        ) : null}
      </div>
    );
  }

  return (
    <DialogContent
      dismissible={!confirmation}
      ref={attachContent}
      // Focusable (not tabbable) so an outside click that keeps the dialog open
      // can return focus here, keeping Enter/Escape/Tab working.
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onInteractOutside={
        allowDismiss
          ? undefined
          : (event) => {
              event.preventDefault();
              // Portalled floating layers (date-picker calendar, Select
              // menu…) are DOM-outside this content but logically inside the
              // dialog. Keep the dialog open (preventDefault above) but do
              // NOT steal focus — that dismisses the popover mid-click and
              // swallows the day/option's own click.
              if (isInteractionInFloatingLayer(event.target)) {
                return;
              }
              restoreDialogFocus(contentRef.current);
            }
      }
      onEscapeKeyDown={
        allowDismiss ? undefined : (event) => event.preventDefault()
      }
      className={cn(
        "max-h-[calc(100dvh-1rem)] flex flex-col sm:max-h-[90vh]",
        scrollBody ? "overflow-hidden" : "overflow-y-auto",
        contentClassName,
      )}
    >
      {inner}
    </DialogContent>
  );
};

const FormDialogFooter = ({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) => {
  const confirmation = React.useContext(ConfirmationDialogContext);
  return (
    // !mt-6: the universal gap above dialog actions must survive being nested
    // inside a `space-y-*` wrapper (whose `> * + *` margin rule otherwise wins
    // on specificity and silently squashes it — happened in DataManagement).
    // Sticky over a hairline, so a long form's actions stay in reach while it
    // scrolls (z above the scroll body's edge fades). `data-dialog-footer`
    // lets the scroll body hand it its bottom room (`DialogScrollBody`).
    <DialogFooter
      confirmation={confirmation}
      data-dialog-footer=""
      className={cn(
        "sticky bottom-0 z-[2] !mt-6 flex-shrink-0 border-t border-border bg-card pt-4",
        className,
      )}
      {...props}
    >
      {enhanceFooterChildren(children)}
    </DialogFooter>
  );
};

export {
  FormDialogShell,
  FormDialogFooter,
  handleDialogKeyDown,
  useDialogKeyFallback,
};
