import * as React from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";

import { cn } from "@/lib/utils";
import { buttonVariants, type ButtonProps } from "@/components/ui/button";
import { DIALOG_OVERLAY_CLASS } from "@/components/ui/dialog";
import { useReturnFocus } from "@/components/ui/return-focus";
import {
  handleDialogKeyDown,
  useDialogKeyFallback,
} from "@/components/ui/form-dialog-shell";

const AlertDialog = AlertDialogPrimitive.Root;

const AlertDialogTrigger = AlertDialogPrimitive.Trigger;

const AlertDialogPortal = AlertDialogPrimitive.Portal;

const AlertDialogOverlay = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Overlay
    className={cn(
      DIALOG_OVERLAY_CLASS, "z-50",
      className
    )}
    {...props}
    ref={ref}
  />
));
AlertDialogOverlay.displayName = AlertDialogPrimitive.Overlay.displayName;

const AlertDialogContent = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content>
>(({ className, onOpenAutoFocus, onCloseAutoFocus, onKeyDown, ...props }, ref) => {
  const returnFocus = useReturnFocus();
  const contentRef =
    React.useRef<React.ElementRef<typeof AlertDialogPrimitive.Content>>(null);

  const setRefs = React.useCallback(
    (node: React.ElementRef<typeof AlertDialogPrimitive.Content> | null) => {
      contentRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  // Same universal keyboard behaviour as FormDialogShell panes: Enter clicks
  // the (first) AlertDialogAction — tagged data-dialog-submit — even when a
  // padding/overlay click moved focus off the auto-focused button. A focused
  // Cancel keeps Enter=cancel (BUTTON targets are excluded). allowDismiss=true
  // leaves Escape entirely to Radix's own document-level close.
  useDialogKeyFallback(contentRef, true);

  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        ref={setRefs}
        data-korvin-dialog-content="true"
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!event.defaultPrevented) handleDialogKeyDown(event, true);
        }}
        // Native-dialog keyboard convention: focus the (first) ACTION button on
        // open — Enter confirms immediately and the focus ring marks the
        // default; Tab reaches Cancel; Escape still closes. Radix's own default
        // (focus the cancel button) made Enter cancel every confirmation.
        onOpenAutoFocus={(event) => {
          returnFocus.remember();
          onOpenAutoFocus?.(event);
          if (event.defaultPrevented) return;
          const action = contentRef.current?.querySelector<HTMLElement>(
            "[data-alert-dialog-action]",
          );
          if (action && !(action as HTMLButtonElement).disabled) {
            event.preventDefault();
            action.focus();
          }
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (!event.defaultPrevented) returnFocus.restore(event);
        }}
        className={cn(
          "korvin-dialog-pop korvin-dialog-firm fixed left-[50%] top-[50%] z-50 grid w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] origin-center gap-4 overflow-y-auto overscroll-contain rounded-lg border border-border-strong/80 bg-card p-5 text-foreground shadow-xl outline-none",
          className
        )}
        {...props}
      />
    </AlertDialogPortal>
  );
});
AlertDialogContent.displayName = AlertDialogPrimitive.Content.displayName;

const AlertDialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col gap-1.5 text-left",
      className
    )}
    {...props}
  />
);
AlertDialogHeader.displayName = "AlertDialogHeader";

const AlertDialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      // A lone button (Close) sits at the trailing edge, as in FormDialogFooter.
      "mt-2 grid w-full grid-flow-col auto-cols-fr gap-2 pb-px [&>*]:w-full [&>*:only-child]:w-auto [&>*:only-child]:justify-self-end",
      className
    )}
    {...props}
  />
);
AlertDialogFooter.displayName = "AlertDialogFooter";

const AlertDialogTitle = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Title
    ref={ref}
    className={cn("font-heading text-base font-semibold tracking-[-0.01em]", className)}
    {...props}
  />
));
AlertDialogTitle.displayName = AlertDialogPrimitive.Title.displayName;

const AlertDialogDescription = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
AlertDialogDescription.displayName =
  AlertDialogPrimitive.Description.displayName;

const AlertDialogAction = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Action>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action> &
    Pick<ButtonProps, "variant" | "size">
>(({ className, variant, size, ...props }, ref) => (
  <AlertDialogPrimitive.Action
    ref={ref}
    // Marks the confirm button so AlertDialogContent can focus it on open
    // (Enter-to-confirm). With several actions the FIRST one is the default.
    data-alert-dialog-action=""
    // Shared with FormDialogShell's key routing: Enter targets this button.
    data-dialog-submit=""
    className={cn(buttonVariants({ variant, size }), className)}
    {...props}
  />
));
AlertDialogAction.displayName = AlertDialogPrimitive.Action.displayName;

const AlertDialogCancel = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Cancel>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel> &
    Pick<ButtonProps, "variant" | "size">
>(({ className, variant = "outline", size, ...props }, ref) => (
  <AlertDialogPrimitive.Cancel
    ref={ref}
    // Shared with FormDialogShell's key routing (inert here since alerts pass
    // allowDismiss=true — Radix owns Escape — but keeps the tagging uniform).
    data-dialog-cancel=""
    className={cn(buttonVariants({ variant, size }), className)}
    {...props}
  />
));
AlertDialogCancel.displayName = AlertDialogPrimitive.Cancel.displayName;

export {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
};
