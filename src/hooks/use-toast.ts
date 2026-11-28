import * as React from "react";
import { toast as sonnerToast, useSonner } from "sonner";

/**
 * Compatibility layer over `sonner`.
 *
 * The whole app calls `toast({ title, description, variant })` through
 * `useToast()`. The viewport is rendered by `<SonnerToaster />`
 * (mounted via `<Toaster />` in `App.tsx`), which is configured in
 * `@/components/ui/sonner.tsx` for:
 *   - top-right placement, below the navbar
 *   - confirmations fade after a few seconds (paused while hovered); errors and
 *     toasts with an action stay until the user dismisses them
 *   - stacked with the most recent toast in front, expanding on hover
 *
 * This hook keeps the existing `{ title, description, variant }` API so the
 * ~300 existing call sites don't need to change. Each call is forwarded into
 * `sonner`'s `toast()` (default) or `toast.error()` (destructive variant).
 */

type ToastVariant = "default" | "destructive";

export type Toast = {
  id?: string | number;
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: ToastVariant;
  /**
   * Optional override (ms). Defaults to CONFIRMATION_MS for a plain
   * confirmation, and to `Infinity` for errors and toasts with an action.
   */
  duration?: number;
  /**
   * Forward-compat fields kept for typing parity with the previous Radix-based
   * implementation. They are accepted but ignored — sonner does not render
   * them.
   */
  action?: React.ReactNode | { label: React.ReactNode; onClick: () => void };
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

type ToastReturn = {
  id: string;
  dismiss: () => void;
  update: (next: Toast) => void;
};

// A confirmation that stayed until dismissed piled up over the tab bars; errors
// and toasts the user may act on still wait for them.
export const CONFIRMATION_MS = 6000;

const fire = (props: Toast): string | number => {
  const { title, description, variant, duration, id, action } = props;
  const hasAction = Boolean(action && typeof action === "object" && "onClick" in action);
  const options = {
    id,
    description,
    duration: duration ?? (variant === "destructive" || hasAction ? Infinity : CONFIRMATION_MS),
    // Sonner renders actions given as { label, onClick }; legacy ReactNode
    // actions (old Radix shape) remain accepted-but-ignored.
    ...(action && typeof action === "object" && "onClick" in action
      ? { action }
      : {}),
  };
  if (variant === "destructive") {
    return sonnerToast.error(title as React.ReactNode, options);
  }
  return sonnerToast(title as React.ReactNode, options);
};

function toast(props: Toast): ToastReturn {
  const id = fire(props);
  return {
    id: String(id),
    dismiss: () => {
      sonnerToast.dismiss(id);
    },
    update: (next: Toast) => {
      fire({ ...next, id });
    },
  };
}

function useToast() {
  const { toasts } = useSonner();

  return {
    /**
     * Active toasts as reported by sonner. Kept for callers that previously
     * read `useToast().toasts`. The shape matches sonner's `ToastT` rather
     * than the old internal Radix shape.
     */
    toasts,
    toast,
    dismiss: (toastId?: string | number) => {
      sonnerToast.dismiss(toastId);
    },
  };
}

export { useToast, toast };
