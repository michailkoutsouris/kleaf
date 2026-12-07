import { createElement } from "react";
import { sileo, type SileoState } from "sileo";

import { ToastBody, ToastIcon, toasterMounted } from "@/components/ui/toaster";
import { recordNotification, type NotificationKind } from "@/lib/notifications-storage";

/**
 * The app's one toast API, over Sileo (`<Toaster />` in `components/ui/toaster.tsx`
 * renders them). Every call site uses `toast({ title, description, variant, actions })`
 * through `useToast()` or the `toast` export.
 *
 * - `default` (and `success`) is a confirmation, `destructive` an error;
 *   `warning` and `info` are the other two kinds.
 * - A confirmation fades after CONFIRMATION_MS (paused while hovered or
 *   focused); an error, and a toast with a live action (`onClick`), stays
 *   until it is dismissed.
 * - `actions` are the related actions, in the toast's body: `{ label, to }`
 *   opens an in-app route; `{ label, onClick }` is a live callback (Undo,
 *   Restart to update) that only the toast on screen can run.
 * - While a business file is open, every toast is also recorded in its
 *   notification history (`notifications.record`) with its `to` actions only:
 *   fire and forget, it never holds up or fails the toast.
 */

type ToastVariant = "default" | "success" | "destructive" | "warning" | "info";

/** A related action: a route to open (kept in the notification history) or a live callback (this toast only). */
export type ToastAction = { label: string; to: string; onClick?: never } | { label: string; onClick: () => void; to?: never };

export type Toast = {
  id?: string;
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** Overrides the time on screen (ms). */
  duration?: number;
  actions?: ToastAction[];
  /** How the notification history keeps it once: the update alert per version, an agent's changes however many windows show them. */
  history?: { source: "toast" | "update"; dedupeKey: string };
};

type ToastReturn = {
  id: string;
  dismiss: () => void;
  update: (next: Toast) => void;
};

// A confirmation that stayed until dismissed piled up over the tab bars; errors
// and toasts the user may act on still wait for them.
export const CONFIRMATION_MS = 6000;
// shortcut: Sileo only keeps the body open on its own (autopilot) for a toast with a
// duration, so "until dismissed" is the longest timer a browser keeps (24.8 days).
export const UNTIL_DISMISSED_MS = 2 ** 31 - 1;

const STATE: Record<ToastVariant, SileoState> = {
  default: "success",
  success: "success",
  destructive: "error",
  warning: "warning",
  info: "info",
};

let counter = 0;

const record = ({ title, description, variant = "default", actions = [], history }: Toast) => {
  // The viewport is mounted only while a business file is open and unlocked.
  if (!toasterMounted() || !title.trim()) return;
  const kind = STATE[variant] as NotificationKind;
  void recordNotification({
    source: history?.source ?? "toast",
    kind,
    title: title.slice(0, 500),
    body: description ? description.slice(0, 5000) : null,
    actions: actions.flatMap((action) => (action.to ? [{ label: action.label, to: action.to }] : [])).slice(0, 5),
    dedupeKey: history?.dedupeKey ?? null,
  }).catch(() => {
    // The history is a convenience: a toast it could not keep is still shown.
  });
};

const show = (id: string, props: Toast) => {
  const { title, description, variant = "default", duration, actions = [] } = props;
  const state = STATE[variant];
  const sticky = variant === "destructive" || actions.some((action) => action.onClick);
  const time = duration ?? (sticky ? UNTIL_DISMISSED_MS : CONFIRMATION_MS);
  const hasBody = Boolean(description) || actions.length > 0 || time === UNTIL_DISMISSED_MS;
  sileo.show({
    id,
    type: state,
    title,
    duration: time,
    icon: createElement(ToastIcon, { id, state, title }),
    description: hasBody
      ? createElement(ToastBody, { id, description, actions, dismissible: time === UNTIL_DISMISSED_MS })
      : undefined,
    // A toast that stays keeps its body open until the person hovers it away.
    ...(time === UNTIL_DISMISSED_MS ? { autopilot: { expand: 150, collapse: UNTIL_DISMISSED_MS } } : {}),
  } as Parameters<typeof sileo.show>[0] & { id: string });
};

function toast(props: Toast): ToastReturn {
  const id = props.id ?? `kleaf-toast-${++counter}`;
  show(id, props);
  record(props);
  return {
    id,
    dismiss: () => sileo.dismiss(id),
    update: (next: Toast) => show(id, next),
  };
}

const dismiss = (id?: string) => (id ? sileo.dismiss(id) : sileo.clear());

function useToast() {
  return { toast, dismiss };
}

export { useToast, toast };
