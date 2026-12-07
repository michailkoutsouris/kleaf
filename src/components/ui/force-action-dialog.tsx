import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import {
  handleDialogKeyDown,
  useDialogKeyFallback,
} from "@/components/ui/form-dialog-shell";
import { DIALOG_OVERLAY_CLASS, DialogFooter, useFrozenWhileClosing, withOpenContext } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * ForceActionDialog — a specialized dialog variant for forceful user actions
 * (forced app refresh, required re-auth, session revoke, etc.).
 *
 * Why a separate primitive from the standard `Dialog`:
 *   - Its z-index (`z-[90]`) sits ABOVE the dropdown/popover/select layer
 *     (`z-[70]`), so nothing can render on top of a forceful prompt.
 *   - The standard `Dialog` intentionally stays at `z-50` so nested
 *     dropdowns/popovers/selects inside regular dialogs still render above
 *     their parent dialog.
 *   - Dismissal guards (no escape key, no pointer-outside close) are enforced
 *     by default rather than relying on every caller to wire them up.
 *
 * Layout subcomponents (Header, Footer, Title, Description) are re-exported
 * from the standard `Dialog` to avoid drift — they share the same Radix Root
 * context and only the Overlay/Content need the dedicated z-index tier.
 */

const ForceActionDialog = withOpenContext(DialogPrimitive.Root);

const ForceActionDialogPortal = DialogPrimitive.Portal;

const ForceActionDialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      DIALOG_OVERLAY_CLASS, "z-[90]",
      className,
    )}
    {...props}
  />
));
ForceActionDialogOverlay.displayName = "ForceActionDialogOverlay";

const ForceActionDialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(
  (
    {
      className,
      children,
      onPointerDownOutside,
      onEscapeKeyDown,
      onOpenAutoFocus,
      onKeyDown,
      ...props
    },
    ref,
  ) => {
    const contentRef =
      React.useRef<React.ElementRef<typeof DialogPrimitive.Content>>(null);

    const setRefs = React.useCallback(
      (node: React.ElementRef<typeof DialogPrimitive.Content> | null) => {
        contentRef.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      },
      [ref],
    );

    // Enter triggers the primary action (tagged data-dialog-submit) no matter
    // where focus sits; allowDismiss=true keeps the Escape branch inert (this
    // dialog deliberately blocks Escape via onEscapeKeyDown below).
    useDialogKeyFallback(contentRef, true);
    const shown = useFrozenWhileClosing(children);

    return (
    <ForceActionDialogPortal>
      <ForceActionDialogOverlay />
      <DialogPrimitive.Content
        ref={setRefs}
        data-kleaf-dialog-content="true"
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!event.defaultPrevented) handleDialogKeyDown(event, true);
        }}
        onPointerDownOutside={(event) => {
          event.preventDefault();
          onPointerDownOutside?.(event);
        }}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          onEscapeKeyDown?.(event);
        }}
        // Focus the PRIMARY action on open (native default-button convention)
        // so Enter triggers the forceful action, not whichever button happens
        // to come first in the DOM. Callers tag it with `data-dialog-primary`;
        // untagged dialogs keep Radix's default focus.
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          const primary = contentRef.current?.querySelector<HTMLElement>(
            "[data-dialog-primary]",
          );
          if (primary && !(primary as HTMLButtonElement).disabled) {
            event.preventDefault();
            primary.focus();
          }
        }}
        className={cn(
          "kleaf-dialog-pop kleaf-dialog-firm kleaf-scrollbar-hidden fixed left-[50%] top-[50%] z-[90] grid w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] origin-center gap-4 overflow-y-auto overscroll-contain kleaf-dialog-surface p-4 outline-none sm:w-[calc(100%-2.5rem)] sm:max-h-[calc(100dvh-2.5rem)]",
          className,
        )}
        {...props}
      >
        {shown}
      </DialogPrimitive.Content>
    </ForceActionDialogPortal>
    );
  },
);
ForceActionDialogContent.displayName = "ForceActionDialogContent";

export {
  DialogDescription as ForceActionDialogDescription,
  DialogHeader as ForceActionDialogHeader,
  DialogTitle as ForceActionDialogTitle,
} from "@/components/ui/dialog";

const ForceActionDialogFooter = (props: React.ComponentProps<typeof DialogFooter>) => (
  <DialogFooter {...props} confirmation />
);

export {
  ForceActionDialogFooter,
  ForceActionDialog,
  ForceActionDialogContent,
};
