/**
 * The app's one toast API: `toast({ title, description, variant, actions })`,
 * imported from here everywhere. This module is the store: it decides how long
 * a toast stays and records it in the notification history; the viewport
 * (`Toaster`, `components/ui/toaster.tsx`) connects to it and draws what it is
 * handed. Nothing outside the viewport knows how toasts are drawn.
 *
 * - `default` (and `success`) is a confirmation, `destructive` an error;
 *   `warning` and `info` are the other two kinds.
 * - A confirmation fades after CONFIRMATION_MS (paused while hovered or
 *   focused); an error, and a toast with a live action (`onClick`), stays
 *   until it is dismissed.
 * - `actions` are the related actions, in the toast's body: `{ label, to }`
 *   opens an in-app route; `{ label, onClick }` is a live callback (Undo,
 *   Restart to update) that only the toast on screen can run.
 * - While the viewport is connected (a business file is open), every toast is
 *   also recorded in its notification history (`notifications.record`) with
 *   its `to` actions only: fire and forget, it never holds up or fails the
 *   toast. A toast raised with no viewport waits for the next one.
 */
import { recordNotification, type NotificationKind } from "@/lib/notifications-storage";
import type { Link } from "@/shared/links";
import { NOTIFICATION_LIMITS } from "@/shared/notification-limits";

export type ToastVariant = "default" | "success" | "destructive" | "warning" | "info";

/** A related action: a route to open (kept in the notification history) or a live callback (this toast only). */
/** A toast action leads somewhere (`link`, resolved to its route `to` by src/lib/toast-actions.ts) or runs a callback. */
export type LinkAction = { label: string; to: string; link: Link; onClick?: never };
export type ToastAction = LinkAction | { label: string; onClick: () => void; to?: never; link?: never };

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

/** What the viewport draws: the toast's kind, and its time on screen (null: until dismissed). */
export type ShownToast = {
  id: string;
  kind: NotificationKind;
  title: string;
  description?: string;
  actions: ToastAction[];
  duration: number | null;
};

export type ToastViewport = { show: (toast: ShownToast) => void; dismiss: (id: string) => void };

type ToastReturn = { id: string; dismiss: () => void; update: (next: Toast) => void };

// A confirmation that stayed until dismissed piled up over the tab bars; errors
// and toasts the user may act on still wait for them.
export const CONFIRMATION_MS = 6000;

const KIND: Record<ToastVariant, NotificationKind> = {
  default: "success",
  success: "success",
  destructive: "error",
  warning: "warning",
  info: "info",
};

let viewport: ToastViewport | null = null;
let waiting: Array<(to: ToastViewport) => void> = [];
let counter = 0;

const send = (command: (to: ToastViewport) => void) => (viewport ? command(viewport) : waiting.push(command));

/** The viewport attaches itself while it is mounted; returns what detaches it. */
export function connectToastViewport(next: ToastViewport): () => void {
  viewport = next;
  const queued = waiting;
  waiting = [];
  queued.forEach((command) => command(next));
  return () => {
    if (viewport === next) viewport = null;
  };
}

const record = ({ title, description, variant = "default", actions = [], history }: Toast) => {
  if (!viewport || !title.trim()) return;
  void recordNotification({
    source: history?.source ?? "toast",
    kind: KIND[variant],
    title: title.slice(0, NOTIFICATION_LIMITS.title),
    body: description ? description.slice(0, NOTIFICATION_LIMITS.body) : null,
    actions: actions
      .flatMap((action) => (action.link ? [action.link] : []))
      .slice(0, NOTIFICATION_LIMITS.actions),
    dedupeKey: history?.dedupeKey ?? null,
  }).catch(() => {
    // The history is a convenience: a toast it could not keep is still shown.
  });
};

const shown = (id: string, { title, description, variant = "default", duration, actions = [] }: Toast): ShownToast => {
  const sticky = variant === "destructive" || actions.some((action) => action.onClick);
  return { id, kind: KIND[variant], title, description, actions, duration: duration ?? (sticky ? null : CONFIRMATION_MS) };
};

export function toast(props: Toast): ToastReturn {
  const id = props.id ?? `kleaf-toast-${++counter}`;
  send((to) => to.show(shown(id, props)));
  record(props);
  return {
    id,
    dismiss: () => send((to) => to.dismiss(id)),
    update: (next: Toast) => send((to) => to.show(shown(id, next))),
  };
}
