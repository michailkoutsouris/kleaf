import * as React from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";

import { cn } from "@/lib/utils";
import { Button, buttonVariants, type ButtonProps } from "@/components/ui/button";
import { DIALOG_OVERLAY_CLASS, useFrozenWhileClosing, withOpenContext } from "@/components/ui/dialog";
import { useReturnFocus } from "@/components/ui/return-focus";
import {
  handleDialogKeyDown,
  useDialogKeyFallback,
} from "@/components/ui/form-dialog-shell";

const AlertDialog = withOpenContext(AlertDialogPrimitive.Root);

const AlertDialogTrigger = AlertDialogPrimitive.Trigger;

const AlertDialogPortal = AlertDialogPrimitive.Portal;

const AlertDialogOverlay = React.forwardRef<
  React.ElementRef<typeof AlertDialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Overlay
    className={cn(
      DIALOG_OVERLAY_CLASS, "z-dialog",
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
>(({ className, children, onOpenAutoFocus, onCloseAutoFocus, onKeyDown, ...props }, ref) => {
  const returnFocus = useReturnFocus();
  const shown = useFrozenWhileClosing(children);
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

  // Escape belongs to Radix. The focused confirmation owns its hold gesture.
  useDialogKeyFallback(contentRef, true);

  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        ref={setRefs}
        data-kleaf-dialog-content="true"
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!event.defaultPrevented) handleDialogKeyDown(event, true);
        }}
        // Focus the action so keyboard users can hold Enter or Space to confirm.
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
          "kleaf-dialog-pop kleaf-dialog-firm fixed left-[50%] top-[50%] z-dialog grid w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] max-w-lg translate-x-[-50%] translate-y-[-50%] origin-center gap-4 overflow-y-auto overscroll-contain kleaf-dialog-surface p-5 outline-none",
          className
        )}
        {...props}
      >
        {shown}
      </AlertDialogPrimitive.Content>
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
      "mt-2 flex flex-wrap justify-end gap-2 pb-px [&>*]:w-auto",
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
    className={cn("font-heading text-base font-medium tracking-heading text-heading", className)}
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
  Omit<ButtonProps, "asChild" | "holdToConfirm">
>((props, ref) => (
  <AlertDialogPrimitive.Action asChild>
    <Button ref={ref} {...props} holdToConfirm data-alert-dialog-action="" />
  </AlertDialogPrimitive.Action>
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
