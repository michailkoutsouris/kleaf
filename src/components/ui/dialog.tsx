import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { Button, type ButtonProps } from "@/components/ui/button";
import { XIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { setOpenedFrom } from "@/lib/opened-from";
import { cn } from "@/lib/utils";
import { useReturnFocus } from "@/components/ui/return-focus";

const SCROLL_FADE_THRESHOLD = 1;

interface DialogScrollFadeState {
  showTopFade: boolean;
  showBottomFade: boolean;
}

const DEFAULT_DIALOG_SCROLL_FADE_STATE: DialogScrollFadeState = {
  showTopFade: false,
  showBottomFade: false,
};

const getDialogScrollFadeState = (
  element: HTMLDivElement,
): DialogScrollFadeState => {
  const overflowY = window.getComputedStyle(element).overflowY;
  const supportsVerticalScroll =
    overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
  const { scrollTop, scrollHeight, clientHeight } = element;
  const hasOverflow =
    supportsVerticalScroll &&
    scrollHeight - clientHeight > SCROLL_FADE_THRESHOLD;

  if (!hasOverflow) {
    return DEFAULT_DIALOG_SCROLL_FADE_STATE;
  }

  return {
    showTopFade: scrollTop > SCROLL_FADE_THRESHOLD,
    showBottomFade:
      scrollTop + clientHeight < scrollHeight - SCROLL_FADE_THRESHOLD,
  };
};

const assignRef = <T,>(ref: React.ForwardedRef<T>, value: T | null): void => {
  if (typeof ref === "function") {
    ref(value);
    return;
  }

  if (ref) {
    ref.current = value;
  }
};

const useDialogScrollFades = (
  forwardedRef: React.ForwardedRef<HTMLDivElement>,
  /** Called once with the element when it mounts. */
  onMount?: (node: HTMLDivElement) => void,
) => {
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const [fadeState, setFadeState] = React.useState<DialogScrollFadeState>(
    DEFAULT_DIALOG_SCROLL_FADE_STATE,
  );

  const setScrollRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (node && !scrollRef.current) onMount?.(node);
      scrollRef.current = node;
      assignRef(forwardedRef, node);
    },
    [forwardedRef, onMount],
  );

  const updateFadeState = React.useCallback(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }

    setFadeState((previous) => {
      const next = getDialogScrollFadeState(element);
      if (
        previous.showTopFade === next.showTopFade &&
        previous.showBottomFade === next.showBottomFade
      ) {
        return previous;
      }

      return next;
    });
  }, []);

  React.useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }

    const handleScroll = () => {
      updateFadeState();
    };

    element.addEventListener("scroll", handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        updateFadeState();
      });
      resizeObserver.observe(element);
    }

    const animationFrameId = requestAnimationFrame(updateFadeState);

    return () => {
      cancelAnimationFrame(animationFrameId);
      element.removeEventListener("scroll", handleScroll);
      resizeObserver?.disconnect();
    };
  }, [updateFadeState]);

  React.useEffect(() => {
    updateFadeState();
  });

  return {
    fadeState,
    setScrollRef,
  };
};

/**
 * Clicking outside a non-dismissable dialog keeps it open but blurs focus to
 * `<body>`, which stops the pane's key handling (Enter submits / Escape cancels,
 * plus Tab and typing) from ever firing — those handlers live on the pane and
 * only see events that bubble through it. Pull focus back into `target`,
 * deferred so it settles after the browser's own focus handling for the same
 * interaction. `target` must be focusable (give panes `tabIndex={-1}`).
 *
 * IMPORTANT: the "is focus already inside?" decision must happen INSIDE the
 * deferred callback, never at call time. Radix fires `onInteractOutside` on
 * POINTERDOWN — at that instant focus is still inside the pane (the browser
 * blurs it on mousedown's default action, which runs after) — so a call-time
 * check would conclude there is nothing to do and the blur would win.
 */
export function restoreDialogFocus(target: HTMLElement | null): void {
  if (!target) {
    return;
  }
  requestAnimationFrame(() => {
    if (target.isConnected && !target.contains(document.activeElement)) {
      target.focus({ preventScroll: true });
    }
  });
}

/**
 * True when an event target sits inside a PORTALLED floating layer — a
 * Select menu, Popover, date-picker calendar, combobox… (every Radix popper
 * mounts inside `[data-radix-popper-content-wrapper]` at `document.body`).
 *
 * Those layers are DOM-outside the DialogContent while logically inside the
 * dialog, so a dialog's "outside interaction" handling must leave them
 * alone: calling `restoreDialogFocus` for a pointerdown on a calendar day
 * yanks focus out of the popover mid-click, the popover dismisses on
 * focus-outside, the day unmounts between mousedown and click, and the
 * selection never happens (keyboard selection worked; the mouse didn't).
 */
export function isInteractionInFloatingLayer(
  target: EventTarget | null,
): boolean {
  return (
    target instanceof Element &&
    Boolean(target.closest("[data-radix-popper-content-wrapper]"))
  );
}

/**
 * The dim behind every modal surface (dialog, alert, forced action, sidecar): a plain
 * dim, no frosted glass, so the page stays legible behind it. It fades with
 * the named overlay motion and is never part of the window's drag region.
 */
const DIALOG_OVERLAY_CLASS =
  "kleaf-overlay kleaf-no-drag fixed inset-0 bg-overlay/35 backdrop-blur-[2px] dark:bg-overlay/70";

/** Whether the dialog around is open; undefined outside one. */
const DialogOpenContext = React.createContext<boolean | undefined>(undefined);

/**
 * What a dialog shows while it plays its closing animation: what it showed open. The page that
 * closes a dialog often clears its record at once, and the dialog would show its "nothing here"
 * state for the length of the animation.
 */
function useFrozenWhileClosing<T>(node: T): T {
  const closing = React.useContext(DialogOpenContext) === false;
  const last = React.useRef(node);
  if (!closing) last.current = node;
  return last.current;
}

type DialogRootProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
};

/** A Radix dialog root that tells its content whether it is open, controlled or not (for useFrozenWhileClosing). */
function withOpenContext<P extends DialogRootProps>(Root: React.ComponentType<P>) {
  const Wrapped = ({ open, defaultOpen, onOpenChange, ...props }: P) => {
    const [own, setOwn] = React.useState(defaultOpen ?? false);
    const isOpen = open ?? own;
    return (
      <DialogOpenContext.Provider value={isOpen}>
        <Root
          {...(props as P)}
          open={isOpen}
          onOpenChange={(next: boolean) => {
            if (open === undefined) setOwn(next);
            onOpenChange?.(next);
          }}
        />
      </DialogOpenContext.Provider>
    );
  };
  return Wrapped;
}

const Dialog = withOpenContext(DialogPrimitive.Root);

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    data-dialog-overlay=""
    className={cn(
      DIALOG_OVERLAY_CLASS, "z-dialog",
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogDismissButton = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (props, ref) => (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon"
      className="kleaf-dialog-dismiss"
      aria-label={t("Close dialog")}
      {...props}
    >
      <XIcon />
    </Button>
  ),
);
DialogDismissButton.displayName = "DialogDismissButton";

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    dismissible?: boolean;
  }
>(({ className, children: liveChildren, dismissible = true, onOpenAutoFocus, onCloseAutoFocus, ...props }, ref) => {
  // The dialog arrives from the direction of what opened it (lib/opened-from.ts).
  const { fadeState, setScrollRef } = useDialogScrollFades(ref, setOpenedFrom);
  const returnFocus = useReturnFocus();
  const children = useFrozenWhileClosing(liveChildren);

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setScrollRef}
        data-kleaf-dialog-content="true"
        onOpenAutoFocus={(event) => {
          returnFocus.remember();
          onOpenAutoFocus?.(event);
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented) returnFocus.restore(event);
        }}
        className={cn(
          "kleaf-dialog-pop kleaf-scrollbar-hidden fixed left-[50%] top-[50%] z-dialog grid w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain kleaf-dialog-surface p-5 outline-none sm:w-[calc(100%-2.5rem)] sm:max-h-[calc(100dvh-2.5rem)]",
          className,
        )}
        {...props}
      >
        {children}
        {dismissible ? (
          <DialogClose asChild>
            <DialogDismissButton onClick={(event) => {
              const cancel = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                "[data-dialog-cancel]",
              );
              if (cancel) {
                cancel.click();
                event.preventDefault();
              }
            }} />
          </DialogClose>
        ) : null}

        {/* Scroll fades — kept mounted and faded via opacity so they ease in/out
            as scrollability changes, instead of popping. */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 z-[1] h-7 bg-gradient-to-b from-card via-card/70 to-transparent transition-opacity duration-fast ease-kleaf",
            fadeState.showTopFade ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-7 bg-gradient-to-t from-card via-card/70 to-transparent transition-opacity duration-fast ease-kleaf",
            fadeState.showBottomFade ? "opacity-100" : "opacity-0",
          )}
        />
      </DialogPrimitive.Content>
    </DialogPortal>
  );
});
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-dialog-header=""
    className={cn("flex flex-col gap-1.5 text-left", className)}
    {...props}
  />
);
DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  confirmation = false,
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { confirmation?: boolean }) => (
  <div
    className={cn(
      // Actions sit at the trailing edge, the primary one last; stacked full-width on a phone.
      "mt-2 flex w-full gap-2 pb-px",
      confirmation
        ? "flex-wrap justify-end [&>*]:w-auto"
        : "flex-col-reverse sm:flex-row sm:justify-end [&>*]:w-full sm:[&>*]:w-auto sm:[&>*]:min-w-[6.5rem]",
      className,
    )}
    {...props}
  />
);
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "font-heading text-base font-medium tracking-heading text-heading",
      className,
    )}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-control leading-snug text-muted-foreground", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

const DialogScrollBody = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, children, ...props }, forwardedRef) => {
  const { fadeState, setScrollRef } = useDialogScrollFades(forwardedRef);

  return (
    // A scroller clips on both axes, so it reaches 12px into the dialog's
    // padding and pads that back: focus rings, halos and invisible hit areas
    // (12px at most) at an edge are drawn, and never make it scroll when its
    // content fits. A footer inside sits flush on the bottom edge and keeps
    // that room in its own padding, so it reads the same pinned or not.
    <div className="relative -m-3 flex min-h-0 flex-1 flex-col">
      <div
        ref={setScrollRef}
        data-dialog-scroll=""
        className={cn(
          "kleaf-scrollbar-hidden min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 has-[[data-dialog-footer]]:pb-0 [&_[data-dialog-footer]]:pb-3",
          className,
        )}
        {...props}
      >
        {children}
      </div>

      {/* Scroll fades — kept mounted and faded via opacity so they ease in/out
          as scrollability changes, instead of popping. */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0 z-[1] h-7 bg-gradient-to-b from-card via-card/70 to-transparent transition-opacity duration-fast ease-kleaf",
          fadeState.showTopFade ? "opacity-100" : "opacity-0",
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-7 bg-gradient-to-t from-card via-card/70 to-transparent transition-opacity duration-fast ease-kleaf",
          fadeState.showBottomFade ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
});
DialogScrollBody.displayName = "DialogScrollBody";

export {
  DIALOG_OVERLAY_CLASS,
  Dialog,
  DialogOpenContext,
  useFrozenWhileClosing,
  withOpenContext,
  DialogTrigger,
  DialogClose,
  DialogDismissButton,
  DialogOverlay,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  DialogScrollBody,
};
