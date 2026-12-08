import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { Button, type ButtonProps } from "@/components/ui/button";
import { DialogPaneContext, useDialogPane } from "@/components/ui/dialog-keys";
import { XIcon } from "@/components/ui/phosphor-icons";
import { useReturnFocus } from "@/components/ui/return-focus";
import { VerticalScrollFades } from "@/components/ui/vertical-scroll-fades";
import { t } from "@/lib/i18n";
import { setOpenedFrom } from "@/lib/opened-from";
import { cn } from "@/lib/utils";

/** The dialog widths: a dialog names one instead of writing its own max-width. */
export const DIALOG_SIZES = {
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
} as const;
export type DialogSize = keyof typeof DIALOG_SIZES;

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

/** A Radix dialog root that tells its content whether it is open, controlled or not. */
function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [own, setOwn] = React.useState(defaultOpen ?? false);
  const isOpen = open ?? own;
  return (
    <DialogOpenContext.Provider value={isOpen}>
      <DialogPrimitive.Root
        {...props}
        open={isOpen}
        onOpenChange={(next) => {
          if (open === undefined) setOwn(next);
          onOpenChange?.(next);
        }}
      />
    </DialogOpenContext.Provider>
  );
}

const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

/** The dim behind every modal surface; its colour and light blur live in `.kleaf-overlay` (index.css). */
const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn("kleaf-overlay kleaf-no-drag fixed inset-0 z-dialog", className)}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * What every modal content does: focus goes back to what opened it when it
 * closes, and an outside click closes it only when `allowDismiss` (a half
 * filled form is never lost to a stray click). Escape always closes; Radix
 * gives it to the topmost layer, so an open list closes first.
 */
function useModalBehaviour(allowDismiss: boolean) {
  const returnFocus = useReturnFocus();
  return {
    onOpenAutoFocus: returnFocus.remember,
    onCloseAutoFocus: (event: Event) => {
      if (!event.defaultPrevented) returnFocus.restore(event);
    },
    onInteractOutside: allowDismiss ? undefined : (event: Event) => event.preventDefault(),
  };
}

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

/** The one modal card: the sidecar's panes draw the same surface. */
export const DIALOG_SURFACE = "kleaf-dialog-surface p-5 outline-none";

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, "onInteractOutside"> & {
    size?: DialogSize;
    /** The corner X; confirmations and the command palette leave it out. */
    dismissible?: boolean;
    allowDismiss?: boolean;
    /** Alerts and confirmations land firmer (`.kleaf-dialog-firm`). */
    firm?: boolean;
  }
>(({ className, children: liveChildren, size = "lg", dismissible = true, allowDismiss = true, firm = false, onOpenAutoFocus, ...props }, ref) => {
  const modal = useModalBehaviour(allowDismiss);
  const open = React.useContext(DialogOpenContext) ?? true;
  const [element, setElement] = React.useState<HTMLDivElement | null>(null);
  const pane = useDialogPane(element, open);
  const children = useFrozenWhileClosing(liveChildren);
  const setRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      // The dialog arrives from the direction of what opened it (lib/opened-from.ts).
      if (node) setOpenedFrom(node);
      setElement(node);
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={setRef}
        {...modal}
        onOpenAutoFocus={(event) => {
          modal.onOpenAutoFocus();
          onOpenAutoFocus?.(event);
        }}
        className={cn(
          "kleaf-dialog-pop kleaf-scrollbar-hidden fixed left-[50%] top-[50%] z-dialog grid translate-x-[-50%] translate-y-[-50%] gap-4 overscroll-contain w-[calc(100%-2.5rem)] max-h-[calc(100dvh-2.5rem)]",
          DIALOG_SURFACE,
          DIALOG_SIZES[size],
          firm && "kleaf-dialog-firm",
          className,
        )}
        {...props}
      >
        <DialogPaneContext.Provider value={pane}>{children}</DialogPaneContext.Provider>
        {dismissible ? (
          <DialogClose asChild>
            <DialogDismissButton />
          </DialogClose>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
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

/**
 * A dialog's scrolling body. It reaches 12px into the dialog's padding and pads
 * that back, so focus rings and hit areas at an edge are drawn and never make it
 * scroll when its content fits. A footer inside sits flush on the bottom edge and
 * keeps that room in its own padding, so it reads the same pinned or not.
 */
const DialogScrollBody = ({ className, children }: { className?: string; children: React.ReactNode }) => (
  <VerticalScrollFades
    surface="card"
    className="-m-3 flex min-h-0 flex-1 flex-col"
    viewportClassName={cn(
      "min-h-0 flex-1 p-3 has-[[data-dialog-footer]]:pb-0 [&_[data-dialog-footer]]:pb-3",
      className,
    )}
  >
    {children}
  </VerticalScrollFades>
);

export {
  Dialog,
  DialogOpenContext,
  useFrozenWhileClosing,
  useModalBehaviour,
  DialogTrigger,
  DialogClose,
  DialogOverlay,
  DialogDismissButton,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogScrollBody,
};
