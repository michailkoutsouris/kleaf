import { createElement, useEffect, type ComponentType, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { MotionConfig, useReducedMotion } from "motion/react";
import { useNavigate } from "react-router-dom";
import { Toaster as SileoToaster, sileo, type SileoState } from "sileo";

import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { WarningIcon, CheckIcon, InfoIcon, XIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { connectToastViewport, type ShownToast, type ToastAction } from "@/lib/toast";

/**
 * The toast viewport, and the one file that knows Sileo: it connects to the
 * toast store (`lib/toast.ts`) and draws what it is handed as Sileo's toasts,
 * in the page panel's bottom-right corner above dialogs; each rises into place
 * and, done, flies up into the top bar's bell (toaster.css).
 * Sileo draws them; this file makes them ours:
 *
 * - the look is tokens in index.css (`--toast-*`, `--sileo-state-*`) drawn by toaster.css: the
 *   floating surface with its edge and shadow, the popup radius, a solid status
 *   badge, outline actions;
 * - the viewport sits in an always-present live region named Notifications
 *   (Sileo mounts its own region with the first toast, too late to be read);
 * - `ToastIcon` tags each toast (`data-toast-id`), hides Sileo's drawing from
 *   assistive tech, and makes Sileo's <button> a group named by the title, out
 *   of the tab order: the toast holds links and buttons, which a button may not;
 * - a folded body stays in the accessibility tree and the tab order (it is only
 *   transparent, toaster.css), and focus inside a toast opens it like hover does
 *   (and pauses its timer); Escape dismisses the toast that has focus;
 * - reduced motion skips Sileo's springs (its own CSS stops its transitions).
 *
 * It is mounted inside the business file gate and the router: while it is
 * connected a business file is open (the store records toasts in its history),
 * and locking the file clears what was on screen.
 */

// shortcut: Sileo only keeps the body open on its own (autopilot) for a toast with a
// duration, so "until dismissed" is the longest timer a browser keeps (24.8 days).
const UNTIL_DISMISSED_MS = 2 ** 31 - 1;

/** The popup radius token in px, so Sileo's shape and its join follow it (0 under .sharp). */
const popupRadius = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--radius-popup")) || 0;

const show = ({ id, kind, title, description, actions, duration }: ShownToast) => {
  const time = duration ?? UNTIL_DISMISSED_MS;
  const stays = duration === null;
  sileo.show({
    id,
    type: kind,
    title,
    duration: time,
    roundness: popupRadius(),
    icon: createElement(ToastIcon, { id, state: kind, title }),
    description:
      description || actions.length > 0 || stays
        ? createElement(ToastBody, { id, description, actions, dismissible: stays })
        : undefined,
    // A toast that stays keeps its body open until the person hovers it away.
    ...(stays ? { autopilot: { expand: 150, collapse: UNTIL_DISMISSED_MS } } : {}),
  } as Parameters<typeof sileo.show>[0] & { id: string });
};

const ICONS: Record<SileoState, ComponentType<{ className?: string }>> = {
  success: CheckIcon,
  error: XIcon,
  warning: WarningIcon,
  info: InfoIcon,
  action: InfoIcon,
  loading: LoadingSpinner,
};

const toastOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>("[data-sileo-toast]") : null;

/** The badge's glyph; it also tags the toast it sits in (see the file comment). */
function ToastIcon({ id, state, title }: { id: string; state: SileoState; title: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const Icon = ICONS[state];
  useLayoutEffect(() => {
    const toast = toastOf(ref.current);
    if (!toast) return;
    toast.dataset.toastId = id;
    toast.setAttribute("role", "group");
    toast.setAttribute("aria-label", title);
    toast.tabIndex = -1;
    toast.querySelector("[data-sileo-canvas]")?.setAttribute("aria-hidden", "true");
    toast.closest("[data-sileo-viewport]")?.setAttribute("aria-live", "off");
  });
  return (
    <span ref={ref} aria-hidden="true" className="contents">
      <Icon className="size-3.5" />
    </span>
  );
}

/** The body: the description, then the related actions (and Dismiss on a toast that stays). */
function ToastBody({
  id,
  description,
  actions,
  dismissible,
}: {
  id: string;
  description?: string;
  actions: ToastAction[];
  dismissible: boolean;
}) {
  const navigate = useNavigate();
  // Sileo's toast is a <button>, so the actions are anchors (a button may not hold a
  // button); `data-sileo-button` keeps Sileo's swipe from capturing their clicks.
  const run = (action?: ToastAction) => (event: ReactMouseEvent) => {
    event.preventDefault();
    sileo.dismiss(id);
    if (action?.to) navigate(action.to);
    else action?.onClick?.();
  };
  const pressOnSpace = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.key !== " ") return;
    event.preventDefault();
    event.currentTarget.click();
  };
  return (
    <>
      {description ? <span className="kleaf-toast-text">{description}</span> : null}
      {actions.length > 0 || dismissible ? (
        <span className="kleaf-toast-actions">
          {actions.map((action) =>
            action.to ? (
              <a key={action.label} href={action.to} data-sileo-button className="kleaf-toast-action" onClick={run(action)}>
                {t(action.label)}
              </a>
            ) : (
              <a key={action.label} href="#" role="button" data-sileo-button className="kleaf-toast-action" onClick={run(action)} onKeyDown={pressOnSpace}>
                {t(action.label)}
              </a>
            ),
          )}
          {dismissible ? (
            <a href="#" role="button" data-sileo-button data-dismiss className="kleaf-toast-action" onClick={run()} onKeyDown={pressOnSpace}>
              {t("Dismiss")}
            </a>
          ) : null}
        </span>
      ) : null}
    </>
  );
}

export function Toaster() {
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const disconnect = connectToastViewport({ show, dismiss: (id) => sileo.dismiss(id) });
    // Sileo opens a toast on mouse enter and closes it on leave: focus does the same.
    const hover = (type: "mouseover" | "mouseout") => (event: FocusEvent) => {
      const toast = toastOf(event.target);
      if (!toast || (event.relatedTarget instanceof Node && toast.contains(event.relatedTarget))) return;
      toast.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: null }));
    };
    const onFocusIn = hover("mouseover");
    const onFocusOut = hover("mouseout");
    // Hovering a toast pauses its timer. A toast that arrives under a pointer at rest (you have
    // just pressed Save, and it lands where your hand already is) was not hovered on purpose: it
    // keeps its time until the pointer really moves on it. (After a layout change the browser
    // reports "the pointer is over this now" without any movement, which is what this tells apart.)
    // No wait after the last movement: a pointer that moves onto a toast reports the new place in
    // its mouseover, before the mousemove; a quick save can put the toast there within a few milliseconds.
    let pointer = { x: -1, y: -1 };
    const unnoticed = new WeakSet<HTMLElement>();
    const onMouseOver = (event: MouseEvent) => {
      const toast = toastOf(event.target);
      if (!toast || !event.isTrusted) return;
      const atRest = event.clientX === pointer.x && event.clientY === pointer.y;
      if (unnoticed.has(toast) || (atRest && !(event.relatedTarget instanceof Node && toast.contains(event.relatedTarget)))) {
        unnoticed.add(toast);
        event.stopPropagation();
        // When the element the pointer was on is still there, React has already told the toast
        // "entered", from that element's mouseout, which ran before this event: take it back.
        toast.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: null }));
      }
    };
    const onMouseMove = (event: MouseEvent) => {
      if (event.clientX === pointer.x && event.clientY === pointer.y) return;
      pointer = { x: event.clientX, y: event.clientY };
      const toast = toastOf(event.target);
      if (!toast || !unnoticed.has(toast)) return;
      unnoticed.delete(toast);
      toast.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: null }));
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      const id = event.key === "Escape" ? toastOf(event.target)?.dataset.toastId : undefined;
      if (!id) return;
      event.stopPropagation();
      sileo.dismiss(id);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mouseover", onMouseOver, true);
    document.addEventListener("mousemove", onMouseMove, true);
    return () => {
      disconnect();
      document.removeEventListener("mouseover", onMouseOver, true);
      document.removeEventListener("mousemove", onMouseMove, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown);
      sileo.clear();
    };
  }, []);

  return (
    <MotionConfig skipAnimations={Boolean(reduceMotion)}>
      {/* Takes no room: Sileo's viewports inside it are fixed. */}
      <section aria-label={t("Notifications")} aria-live="polite">
        <SileoToaster
          position="bottom-right"
          // The viewport pads 12px itself: toasts sit in the page panel's bottom-right corner, as far in
          // from its edges as the page content is; left of the notification center while it is open.
          offset={{
            bottom: "calc(var(--panel-inset) + var(--layout-pad) - 0.75rem)",
            right: "calc(var(--panel-inset) + var(--layout-pad) - 0.75rem + var(--notifications-room))",
          }}
        />
      </section>
    </MotionConfig>
  );
}
