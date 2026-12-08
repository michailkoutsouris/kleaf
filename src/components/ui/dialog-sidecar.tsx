import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { Button } from "@/components/ui/button";
import {
  DIALOG_OVERLAY_CLASS,
  DialogOpenContext,
  isInteractionInFloatingLayer,
  restoreDialogFocus,
} from "@/components/ui/dialog";
import { ActionsMenu, type ActionsMenuSection } from "@/components/ui/actions-menu";
import { CaretDownIcon, CaretLeftIcon, CaretRightIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { useReturnFocus } from "@/components/ui/return-focus";
import { t } from "@/lib/i18n";
import { setOpenedFrom } from "@/lib/opened-from";
import { prefersReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Sidecar dialogs — a host "add" dialog with a strip of quick-add buttons on
 * its right. Each button opens a related "add" dialog beside the host
 * (side by side from 1280px; narrower, the buttons sit above the host and the
 * related dialog takes the host's place until it closes). Created entities can flow back into the host form.
 *
 * Layout note: the host and the secondary are rendered as PANES inside ONE Radix
 * dialog (one overlay, one focus scope) rather than two competing modals.
 * `FormDialogShell` detects {@link useInSidecarLayout} and renders as a bare card
 * pane instead of a centered modal, so existing dialogs compose unchanged.
 */

export interface SidecarRenderApi {
  /** Close just the secondary dialog and return focus to the host. */
  close: () => void;
}

export interface SidecarAction {
  id: string;
  label: string;
  /** Icon for the related page (usually its module icon); plays on button hover. */
  icon?: React.ComponentType<{ className?: string }>;
  /** Renders the related dialog as a pane (e.g. `<CustomerDialog open onClose=… />`); a `menu`
   *  action shows it only when a pick calls `openPane`. */
  render?: (api: SidecarRenderApi) => React.ReactNode;
  /** The record's actions as a menu under the button (the row's More actions), not a pane. */
  menu?: {
    sections: ActionsMenuSection[];
    /** Runs a pick; one that needs input of its own calls `openPane` to show `render` beside the host. */
    onAction: (key: string, api: { openPane: () => void }) => void;
    disabled?: boolean;
  };
}

interface SidecarLayout {
  /** True while a secondary (related) dialog is open beside the host. */
  secondaryOpen: boolean;
}

const SidecarLayoutContext = React.createContext<SidecarLayout | null>(null);

/** Returns the sidecar layout when a component renders inside a
 *  {@link DialogSidecarHost} pane, otherwise `null`. */
export const useInSidecarLayout = () => React.useContext(SidecarLayoutContext);

interface DialogSidecarHostProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quick-add actions shown as buttons beside the host. Empty → behaves like a normal dialog. */
  actions: SidecarAction[];
  children: React.ReactNode;
}

/**
 * Drop-in replacement for `<Dialog>` around a `FormDialogShell` host. Pass the
 * related quick-add `actions`; the host form stays as `children`.
 */
/** The pane's position in the overlay, ignoring transforms (an arriving
 *  dialog is mid-scale), or null while it is hidden. */
function layoutPosition(node: HTMLElement) {
  if (!node.offsetParent) return null;
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = node; n; n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  return { x, y };
}

/**
 * When a related pane opens or closes, the centred host jumps to its new
 * place; glide it there instead (FLIP). Call `remember()` just before the
 * change; once the DOM has changed, the host starts where it was and animates
 * the offset away, on the motion tokens. Skipped under reduced motion.
 */
function useGlideOnMove(ref: React.RefObject<HTMLElement | null>, trigger: unknown) {
  const from = React.useRef<{ x: number; y: number } | null>(null);
  React.useLayoutEffect(() => {
    const node = ref.current;
    const start = from.current;
    from.current = null;
    const to = node ? layoutPosition(node) : null;
    if (!node || !start || !to || typeof node.animate !== "function") return;
    if (prefersReducedMotion()) return;
    const dx = start.x - to.x;
    const dy = start.y - to.y;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    const style = getComputedStyle(node);
    node.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
      {
        duration: parseFloat(style.getPropertyValue("--dur-med")) || 0,
        easing: style.getPropertyValue("--ease-out").trim() || "ease-out",
      },
    );
  }, [ref, trigger]);
  return React.useCallback(() => {
    from.current = ref.current ? layoutPosition(ref.current) : null;
  }, [ref]);
}

export function DialogSidecarHost({
  open,
  onOpenChange,
  actions,
  children,
}: DialogSidecarHostProps) {
  // If this host is itself rendered as a secondary pane inside another sidecar
  // (e.g. VehicleDialog opened from the Appointment dialog), don't nest a second
  // dialog/overlay or show sub-actions — just render the form as a pane. The
  // enclosing sidecar already provides the pane layout context.
  const nestedInSidecar = useInSidecarLayout() !== null;
  const [activeId, setActiveId] = React.useState<string | null>(null);
  // The related pane plays its exit before it unmounts (index.css,
  // .kleaf-sidecar-pane[data-state="closed"]).
  const [leaving, setLeaving] = React.useState(false);
  const returnFocus = useReturnFocus();
  const activeAction = actions.find((action) => action.id === activeId) ?? null;
  const secondaryPaneRef = React.useRef<HTMLDivElement | null>(null);
  const hostPaneRef = React.useRef<HTMLDivElement | null>(null);
  const secondaryOpen = activeAction !== null;
  const rememberHostPlace = useGlideOnMove(hostPaneRef, secondaryOpen);
  const openSecondary = (id: string) => {
    rememberHostPlace();
    setActiveId(id);
  };
  const finishClose = React.useCallback(() => {
    rememberHostPlace();
    setLeaving(false);
    setActiveId(null);
  }, [rememberHostPlace]);
  const closeSecondary = React.useCallback(() => {
    const pane = secondaryPaneRef.current;
    // Nothing will play the exit (no Web Animations, as in jsdom, or no
    // stylesheet): unmount at once rather than wait for an animationend.
    const canAnimate =
      pane !== null &&
      typeof pane.getAnimations === "function" &&
      getComputedStyle(pane).animationName !== "none";
    if (!canAnimate) finishClose();
    else setLeaving(true);
  }, [finishClose]);

  // Whenever the host closes, drop any open secondary so it doesn't reappear.
  React.useEffect(() => {
    if (!open) {
      setLeaving(false);
      setActiveId(null);
    }
  }, [open]);

  // When the host + a second pane are wider than the viewport, edge arrows (not
  // a scrollbar) navigate between them. The overlay sits OUTSIDE Radix's
  // react-remove-scroll lock, so wheel/`scroll` events on it are swallowed — we
  // drive the scroll programmatically (which works) and refresh the arrows
  // directly instead of relying on the (unreliable) `scroll` event.
  const overlayElRef = React.useRef<HTMLDivElement | null>(null);
  const contentElRef = React.useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = React.useState({ left: false, right: false });

  // Pane swaps drop focus: opening the secondary unmounts the quick-add button
  // that was just clicked, and closing it unmounts the focused pane — either
  // way focus falls to <body> and the panes' Enter/Escape handling goes dead.
  // After each swap, move focus onto the front pane (the last one in the DOM
  // that is not leaving) unless the user already focused something inside it.
  React.useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const content = contentElRef.current;
      if (!content) return;
      const panes = Array.from(
        content.querySelectorAll<HTMLElement>('[data-kleaf-dialog-content="true"]'),
      ).filter((pane) => !pane.closest('[data-state="closed"]'));
      const front = panes[panes.length - 1];
      if (front && !front.contains(document.activeElement)) {
        front.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, secondaryOpen, leaving]);

  // Which sides have off-screen content. Horizontal overflow only happens in the
  // two-pane case, so we key purely off scroll geometry.
  const updateEdges = React.useCallback(() => {
    const el = overlayElRef.current;
    if (!el) return;
    const overflowing = el.scrollWidth > el.clientWidth + 4;
    setEdges(
      overflowing
        ? {
            left: el.scrollLeft > 4,
            right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
          }
        : { left: false, right: false },
    );
  }, []);

  const scrollToSide = React.useCallback(
    (side: "left" | "right") => {
      const el = overlayElRef.current;
      if (!el) return;
      el.scrollLeft = side === "left" ? 0 : el.scrollWidth - el.clientWidth;
      updateEdges();
    },
    [updateEdges],
  );

  // The host arrives from the direction of what opened it, like any dialog.
  const setContentRef = React.useCallback((node: HTMLDivElement | null) => {
    if (node && !contentElRef.current) setOpenedFrom(node);
    contentElRef.current = node;
  }, []);

  // Capture the overlay via a callback ref (robust against portal/effect timing).
  const overlayRef = React.useCallback((node: HTMLDivElement | null) => {
    overlayElRef.current = node;
  }, []);

  React.useEffect(() => {
    const el = overlayElRef.current;
    if (!open || !el) return;
    updateEdges();
    const raf = requestAnimationFrame(updateEdges);
    // Horizontal wheel/trackpad → scroll the overlay ourselves (react-remove-
    // scroll would otherwise swallow it); vertical wheel passes through to the
    // pane's own scroll body.
    const onWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 4) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      el.scrollLeft += event.deltaX;
      updateEdges();
    };
    el.addEventListener("scroll", updateEdges, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    // A second pane opening widens the scrollable content — observe it (a
    // ResizeObserver on the fixed-size overlay alone would miss that).
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(updateEdges)
        : null;
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", updateEdges);
      el.removeEventListener("wheel", onWheel);
      observer?.disconnect();
    };
  }, [open, secondaryOpen, updateEdges]);

  if (nestedInSidecar) {
    return <>{children}</>;
  }

  return (
    <DialogOpenContext.Provider value={open}>
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* The overlay is the scroll container: the dialog keeps its natural
            size and, when it's taller than the viewport, the whole screen
            scrolls (instead of the card shrinking with an inner scrollbar).
            The flex wrapper centres the card when it fits, and its padding
            gives the card's shadow room so it isn't cropped at the edges. */}
        <DialogPrimitive.Overlay
          ref={overlayRef}
          data-dialog-overlay=""
          className={cn(
            // Scrolls both axes (no visible scrollbar): vertically when a tall
            // pane overflows; horizontally when the host + a second pane don't
            // fit side by side — but that overflow is navigated via the edge
            // arrows below, not a scrollbar. Panes keep their natural size.
            DIALOG_OVERLAY_CLASS,
            "kleaf-scrollbar-hidden z-dialog overflow-auto",
          )}
        >
          {/* `w-max min-w-full`: at least the viewport (so a single dialog that
              fits stays centred) but grows to the panes' combined width so the
              overlay can scroll to reach both. */}
          <div className="flex min-h-full w-max min-w-full items-center justify-center p-4 sm:p-6">
            <DialogPrimitive.Content
              ref={setContentRef}
              // Add/edit dialogs: the ONLY way out is the Cancel/Close button —
              // a stray click outside or an Escape must not discard a half-filled
              // form. (Confirmation/delete use AlertDialog, unaffected.)
              onInteractOutside={(event) => {
                event.preventDefault();
                // Portalled floating layers (date-picker calendar, Select
                // menu…) are DOM-outside the panes but logically inside the
                // dialog — stealing focus from them dismisses the popover
                // mid-click and swallows the selection. Keep the dialog open
                // (preventDefault above) and leave their focus alone.
                if (isInteractionInFloatingLayer(event.target)) {
                  return;
                }
                // Clicking outside blurs focus off the panes, which kills their
                // Enter/Escape/Tab handling. Return focus to the active pane —
                // the last (secondary) pane wins when two are open side by side.
                const panes = contentElRef.current?.querySelectorAll<HTMLElement>(
                  '[data-kleaf-dialog-content="true"]',
                );
                restoreDialogFocus(
                  panes && panes.length
                    ? panes[panes.length - 1]
                    : contentElRef.current,
                );
              }}
              onEscapeKeyDown={(event) => event.preventDefault()}
              onOpenAutoFocus={returnFocus.remember}
              onCloseAutoFocus={returnFocus.restore}
              // This Content is a click-focusable (tabindex=-1) flex CONTAINER
              // around the panes — clicking the gap between/around them would
              // move focus onto it, off the panes. The key fallback keeps
              // Escape/Enter working regardless; this restores focus to the
              // front pane so Tab order and typing continue naturally too.
              onPointerDown={(event) => {
                const target = event.target as HTMLElement | null;
                if (target?.closest('[data-kleaf-dialog-content="true"]')) {
                  return; // clicked inside a pane — leave focus alone
                }
                // Portal events bubble through the REACT tree, so a click on
                // a pane's portalled popper (calendar, Select…) lands here
                // with a DOM target outside every pane. Leave it alone too.
                if (isInteractionInFloatingLayer(target)) {
                  return;
                }
                const panes = contentElRef.current?.querySelectorAll<HTMLElement>(
                  '[data-kleaf-dialog-content="true"]',
                );
                restoreDialogFocus(
                  panes && panes.length
                    ? panes[panes.length - 1]
                    : contentElRef.current,
                );
              }}
              className={cn(
                "relative z-dialog flex origin-center outline-none",
                "w-auto max-w-full",
                // Side by side from 1280px; narrower, the quick-add buttons sit
                // above the host and a related dialog takes the host's place.
                "flex-col items-center gap-4 xl:flex-row xl:items-center xl:gap-5",
                // Narrower, the quick-add strip (44px and its 16px gap) sits above
                // the host: the host pane leaves room for it so its footer stays on screen.
                actions.length > 0 && !secondaryOpen && "max-xl:[--sidecar-strip-h:3.75rem]",
                // The dialog motion around no resting transform: the card is
                // flex-centred, not translate-centred.
                "kleaf-dialog-pop kleaf-dialog-flow",
              )}
            >
          {/* Host form pane — wide: first column; narrower: last row, and hidden
              (still mounted, so nothing typed is lost) while a related dialog is open.
              Above the related pane, which slides out from behind it. */}
          <SidecarLayoutContext.Provider value={{ secondaryOpen }}>
            <div ref={hostPaneRef} className={cn("relative z-[1] order-3 flex min-h-0 xl:order-1", secondaryOpen && "max-xl:hidden")}>{children}</div>
          </SidecarLayoutContext.Provider>

          {/* Quick-add buttons — beside the host (above it on narrower
              windows). Raised cards so they read on the dim, but smaller,
              quieter and less lifted than the dialog itself. Hidden while a
              related pane is open. */}
          {actions.length > 0 && !secondaryOpen ? (
            <div className="kleaf-sidecar-actions order-1 flex shrink-0 flex-row flex-wrap items-center justify-center gap-2 xl:order-2 xl:w-56 xl:flex-col xl:items-stretch">
              {actions.map((action) => {
                const Mark = action.menu ? CaretDownIcon : PlusIcon;
                const button = (
                  <Button
                    key={action.id}
                    type="button"
                    variant="outline"
                    onClick={action.menu ? undefined : () => openSecondary(action.id)}
                    className="kleaf-sidecar-action group/quick h-11 justify-start gap-2.5 px-3.5 text-sm"
                  >
                    {action.icon ? (
                      <action.icon aria-hidden="true" className="text-muted-foreground group-hover/quick:text-foreground" />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate text-left">{action.label}</span>
                    <Mark aria-hidden="true" className="text-muted-foreground group-hover/quick:text-foreground" />
                  </Button>
                );
                const { menu } = action;
                return menu ? (
                  <ActionsMenu
                    key={action.id}
                    trigger={button}
                    sections={menu.sections}
                    disabled={menu.disabled}
                    onAction={(key) => menu.onAction(key, { openPane: () => openSecondary(action.id) })}
                  />
                ) : (
                  button
                );
              })}
            </div>
          ) : null}

          {/* Secondary (related add) pane — desktop: right column; mobile: on top. */}
          {activeAction ? (
            <SidecarLayoutContext.Provider value={{ secondaryOpen: true }}>
              <div
                ref={secondaryPaneRef}
                data-state={leaving ? "closed" : "open"}
                onAnimationEnd={(event) => {
                  if (leaving && event.target === event.currentTarget) finishClose();
                }}
                className="kleaf-sidecar-pane order-2 flex min-h-0 xl:order-3"
              >
                {activeAction.render?.({ close: closeSecondary })}
              </div>
            </SidecarLayoutContext.Provider>
          ) : null}
            </DialogPrimitive.Content>
          </div>

        </DialogPrimitive.Overlay>

        {/* Edge navigation — a SIBLING of the overlay (not a child): the
            overlay's backdrop-filter establishes a containing block, which would
            make these `fixed` arrows scroll away with its content. As portal
            siblings they pin to the viewport edges. Shown only when a SECOND
            dialog is open AND the two panes overflow horizontally (not for the
            host + quick-add buttons); each side hides once you reach it. */}
        {secondaryOpen ? (
          <>
            {/* Left edge — kept mounted so it fades/scales in & out (rather than
                popping) as you scroll to/from the edge. */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none fixed inset-y-0 left-0 z-dialog-nav w-24 bg-gradient-to-r from-overlay/25 to-transparent transition-opacity duration-med ease-kleaf",
                edges.left ? "opacity-100" : "opacity-0",
              )}
            />
            <button
              type="button"
              aria-label={t("Scroll to the previous dialog")}
              onClick={() => scrollToSide("left")}
              className={cn(
                "fixed left-3 top-1/2 z-dialog-nav flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-hairline border-border-strong bg-popover text-foreground shadow-lg transition-[opacity,transform,background-color] duration-med ease-kleaf hover:bg-fill-hover",
                edges.left
                  ? "pointer-events-auto scale-100 opacity-100"
                  : "pointer-events-none scale-90 opacity-0",
              )}
            >
              <CaretLeftIcon className="h-5 w-5" />
            </button>
            {/* Right edge */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none fixed inset-y-0 right-0 z-dialog-nav w-24 bg-gradient-to-l from-overlay/25 to-transparent transition-opacity duration-med ease-kleaf",
                edges.right ? "opacity-100" : "opacity-0",
              )}
            />
            <button
              type="button"
              aria-label={t("Scroll to the next dialog")}
              onClick={() => scrollToSide("right")}
              className={cn(
                "fixed right-3 top-1/2 z-dialog-nav flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border-hairline border-border-strong bg-popover text-foreground shadow-lg transition-[opacity,transform,background-color] duration-med ease-kleaf hover:bg-fill-hover",
                edges.right
                  ? "pointer-events-auto scale-100 opacity-100"
                  : "pointer-events-none scale-90 opacity-0",
              )}
            >
              <CaretRightIcon className="h-5 w-5" />
            </button>
          </>
        ) : null}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
    </DialogOpenContext.Provider>
  );
}
