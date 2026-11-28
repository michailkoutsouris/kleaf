import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { Button } from "@/components/ui/button";
import {
  DIALOG_OVERLAY_CLASS,
  isInteractionInFloatingLayer,
  restoreDialogFocus,
} from "@/components/ui/dialog";
import { ChevronLeft, ChevronRight } from "@/components/ui/phosphor-icons";
import { AnimatedIcon } from "@/components/ui/animated-action-icon";
import { useReturnFocus } from "@/components/ui/return-focus";
import { Separator } from "@/components/ui/separator";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Sidecar dialogs — a host "add" dialog with a strip of ghosted quick-add
 * buttons on its right. Each button opens a related "add" dialog beside the host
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
  /** Renders the related "add" dialog (e.g. `<CustomerDialog open onClose=… />`). */
  render: (api: SidecarRenderApi) => React.ReactNode;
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
  /** Quick-add actions shown as ghosted buttons. Empty → behaves like a normal dialog. */
  actions: SidecarAction[];
  children: React.ReactNode;
}

/**
 * Drop-in replacement for `<Dialog>` around a `FormDialogShell` host. Pass the
 * related quick-add `actions`; the host form stays as `children`.
 */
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
  const returnFocus = useReturnFocus();
  const activeAction = actions.find((action) => action.id === activeId) ?? null;
  const closeSecondary = React.useCallback(() => setActiveId(null), []);

  // Whenever the host closes, drop any open secondary so it doesn't reappear.
  React.useEffect(() => {
    if (!open) setActiveId(null);
  }, [open]);

  const secondaryOpen = activeAction !== null;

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
  // After each swap, move focus onto the front pane (the last one in the DOM)
  // unless the user already focused something inside it.
  React.useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const content = contentElRef.current;
      if (!content) return;
      const panes = content.querySelectorAll<HTMLElement>(
        '[data-korvin-dialog-content="true"]',
      );
      const front = panes[panes.length - 1];
      if (front && !front.contains(document.activeElement)) {
        front.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open, secondaryOpen]);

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
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* The overlay is the scroll container: the dialog keeps its natural
            size and, when it's taller than the viewport, the whole screen
            scrolls (instead of the card shrinking with an inner scrollbar).
            The flex wrapper centres the card when it fits, and its padding
            gives the card's shadow room so it isn't cropped at the edges. */}
        <DialogPrimitive.Overlay
          ref={overlayRef}
          className={cn(
            // Scrolls both axes (no visible scrollbar): vertically when a tall
            // pane overflows; horizontally when the host + a second pane don't
            // fit side by side — but that overflow is navigated via the edge
            // arrows below, not a scrollbar. Panes keep their natural size.
            DIALOG_OVERLAY_CLASS,
            "korvin-scrollbar-hidden z-50 overflow-auto",
          )}
        >
          {/* `w-max min-w-full`: at least the viewport (so a single dialog that
              fits stays centred) but grows to the panes' combined width so the
              overlay can scroll to reach both. */}
          <div className="flex min-h-full w-max min-w-full items-center justify-center p-4 sm:p-6">
            <DialogPrimitive.Content
              ref={contentElRef}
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
                  '[data-korvin-dialog-content="true"]',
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
                if (target?.closest('[data-korvin-dialog-content="true"]')) {
                  return; // clicked inside a pane — leave focus alone
                }
                // Portal events bubble through the REACT tree, so a click on
                // a pane's portalled popper (calendar, Select…) lands here
                // with a DOM target outside every pane. Leave it alone too.
                if (isInteractionInFloatingLayer(target)) {
                  return;
                }
                const panes = contentElRef.current?.querySelectorAll<HTMLElement>(
                  '[data-korvin-dialog-content="true"]',
                );
                restoreDialogFocus(
                  panes && panes.length
                    ? panes[panes.length - 1]
                    : contentElRef.current,
                );
              }}
              className={cn(
                "relative z-50 flex origin-center outline-none",
                "w-auto max-w-full",
                // Side by side from 1280px; narrower, the quick-add buttons sit
                // above the host and a related dialog takes the host's place.
                "flex-col items-center gap-4 xl:flex-row xl:items-center xl:gap-5",
                // Narrower, the quick-add strip (44px and its 16px gap) sits above
                // the host: the host pane leaves room for it so its footer stays on screen.
                actions.length > 0 && !secondaryOpen && "max-xl:[--sidecar-strip-h:3.75rem]",
                // Translate-free open/close (the card is flex-centred now, so the
                // old translate(-50%,-50%) keyframes would shove it mid-animation).
                "korvin-pop",
              )}
            >
          {/* Host form pane — wide: first column; narrower: last row, and hidden
              (still mounted, so nothing typed is lost) while a related dialog is open. */}
          <SidecarLayoutContext.Provider value={{ secondaryOpen }}>
            <div className={cn("order-3 flex min-h-0 xl:order-1", secondaryOpen && "max-xl:hidden")}>{children}</div>
          </SidecarLayoutContext.Provider>

          {/* Ghosted quick-add buttons — float in the blur to the right of the
              host (above it on mobile). Hidden once a secondary pane is open. */}
          {actions.length > 0 && !secondaryOpen ? (
            <div className="order-1 flex shrink-0 flex-row flex-wrap items-center justify-center gap-4 xl:order-2 xl:min-w-52 xl:flex-col xl:items-stretch xl:justify-center xl:gap-4">
              {actions.map((action, index) => {
                return (
                  <React.Fragment key={action.id}>
                    {index > 0 ? (
                      <Separator
                        orientation="vertical"
                        className="h-8 self-center xl:h-px xl:w-full"
                      />
                    ) : null}
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setActiveId(action.id)}
                      className="h-auto justify-start gap-2.5 rounded-lg px-4 py-3 text-sm font-medium text-foreground/90 hover:bg-foreground/10 hover:text-foreground"
                    >
                      {action.icon ? (
                        <AnimatedIcon icon={action.icon} className="h-5 w-5" />
                      ) : null}
                      <span className="truncate">{action.label}</span>
                    </Button>
                  </React.Fragment>
                );
              })}
            </div>
          ) : null}

          {/* Secondary (related add) pane — desktop: right column; mobile: on top. */}
          {activeAction ? (
            <SidecarLayoutContext.Provider value={{ secondaryOpen: true }}>
              <div className="order-2 flex min-h-0 xl:order-3">
                {activeAction.render({ close: closeSecondary })}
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
                "pointer-events-none fixed inset-y-0 left-0 z-[60] w-24 bg-gradient-to-r from-overlay/25 to-transparent transition-opacity duration-300 ease-korvin",
                edges.left ? "opacity-100" : "opacity-0",
              )}
            />
            <button
              type="button"
              aria-label={t("Scroll to the previous dialog")}
              onClick={() => scrollToSide("left")}
              className={cn(
                "fixed left-3 top-1/2 z-[61] flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong/80 bg-popover text-foreground shadow-lg transition-[opacity,transform,background-color] duration-300 ease-korvin hover:bg-secondary",
                edges.left
                  ? "pointer-events-auto scale-100 opacity-100"
                  : "pointer-events-none scale-90 opacity-0",
              )}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            {/* Right edge */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none fixed inset-y-0 right-0 z-[60] w-24 bg-gradient-to-l from-overlay/25 to-transparent transition-opacity duration-300 ease-korvin",
                edges.right ? "opacity-100" : "opacity-0",
              )}
            />
            <button
              type="button"
              aria-label={t("Scroll to the next dialog")}
              onClick={() => scrollToSide("right")}
              className={cn(
                "fixed right-3 top-1/2 z-[61] flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border-strong/80 bg-popover text-foreground shadow-lg transition-[opacity,transform,background-color] duration-300 ease-korvin hover:bg-secondary",
                edges.right
                  ? "pointer-events-auto scale-100 opacity-100"
                  : "pointer-events-none scale-90 opacity-0",
              )}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        ) : null}
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
