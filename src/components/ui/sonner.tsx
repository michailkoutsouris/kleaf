import { useTheme } from "next-themes";
import { Toaster as Sonner, toast as sonnerToast, useSonner } from "sonner";

import { X } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

type ToasterProps = React.ComponentProps<typeof Sonner>;

/**
 * App-wide toast viewport. Sonner is the single rendering surface for every
 * `toast(...)` call (the `useToast` hook in `@/hooks/use-toast` forwards into
 * it). Configured per the project notification spec:
 *
 *   - top-right of the viewport, just below the page head's title row at rest, so a toast that stays (Restart to update) never covers the page's actions.
 *   - `expand={false}` so the stack is compact by default and expands on
 *     hover (Sonner's built-in stack-and-hover-expand behaviour).
 *   - durations are set per toast in `@/hooks/use-toast` (confirmations fade,
 *     errors stay until dismissed).
 *   - `closeButton` so every toast has an explicit dismiss affordance.
 *     Always visible, sized and styled like the shared table icon-action
 *     button (`size="icon-sm"` ghost variant + `korvin-icon-action`).
 *   - newest toast renders at the front of the stack (Sonner default).
 *   - `zIndex: 100` so the toast stack paints ABOVE an open dialog/sheet/alert
 *     (overlay `z-50`, sidecar arrows `z-61`, popovers `z-70`) — otherwise a
 *     dialog's `backdrop-blur` overlay covers the toasts (blurred + unclickable).
 */
const SonnerToaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();
  // When more than one toast is stacked, show a "Dismiss all" affordance above
  // the stack and push the toasts down to make room for it.
  const { toasts } = useSonner();
  const showDismissAll = toasts.length > 1;

  return (
    <>
      <Sonner
        theme={theme as ToasterProps["theme"]}
        position="top-right"
        expand={false}
        visibleToasts={9}
        closeButton
        offset={{
          top: showDismissAll ? "calc(var(--panel-inset) + var(--page-head-h) + 3.5rem)" : "calc(var(--panel-inset) + var(--page-head-h) + 0.75rem)",
          right: "var(--layout-pad)",
        }}
        mobileOffset={{
          top: showDismissAll ? "calc(var(--panel-inset) + var(--page-head-h) + 3.5rem)" : "calc(var(--panel-inset) + var(--page-head-h) + 0.75rem)",
          right: "var(--layout-pad)",
        }}
        gap={10}
        className="toaster korvin-no-drag group"
        style={{ zIndex: 100 }}
        toastOptions={{
          duration: Infinity,
          classNames: {
            // `pointer-events-auto`: an open modal dialog sets `body { pointer-
            // events: none }`, which the toasts would otherwise inherit, leaving
            // their close button unclickable. Each toast re-enables itself.
            toast:
              "group toast pointer-events-auto group-[.toaster]:bg-card group-[.toaster]:text-foreground group-[.toaster]:border group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-lg group-[.toaster]:font-body group-[.toaster]:p-4 group-[.toaster]:pr-12 group-[.toaster]:!flex-col group-[.toaster]:!items-stretch",
            title:
              "group-[.toast]:font-semibold group-[.toast]:text-[0.85rem] group-[.toast]:tracking-[0.01em] group-[.toast]:text-foreground",
            description:
              "group-[.toast]:text-muted-foreground group-[.toast]:text-[0.8125rem] group-[.toast]:leading-snug",
            // Full-width row at the bottom of the toast, in the accent colours.
            actionButton:
              "group-[.toast]:!w-[calc(100%+2rem)] group-[.toast]:!max-w-none group-[.toast]:!-mr-8 group-[.toast]:!mt-3 group-[.toast]:!h-9 group-[.toast]:!justify-center group-[.toast]:!rounded-md group-[.toast]:!border group-[.toast]:!border-[length:1px] group-[.toast]:!border-solid group-[.toast]:!border-border group-[.toast]:!bg-transparent group-[.toast]:!text-foreground group-[.toast]:!text-sm group-[.toast]:!font-medium hover:group-[.toast]:!bg-secondary",
            cancelButton:
              "group-[.toast]:rounded-md group-[.toast]:border group-[.toast]:border-border group-[.toast]:bg-secondary group-[.toast]:text-muted-foreground",
            // Matches the shared table icon-action button: ghost variant,
            // `size="icon-sm"` (32×32 on desktop), theme-aware `rounded-md`
            // (follows `--radius-md`), subdued `text-foreground/60` resting
            // colour and `bg-secondary` + full-foreground hover. Always visible
            // — no opacity-on-hover gating. `!important` is required because
            // sonner's own stylesheet sets close-button colours/positioning.
            closeButton: [
              "group-[.toast]:!left-auto group-[.toast]:!right-2 group-[.toast]:!top-2",
              "group-[.toast]:!translate-x-0 group-[.toast]:!translate-y-0",
              "group-[.toast]:!h-8 group-[.toast]:!w-8 group-[.toast]:!rounded-md",
              "group-[.toast]:!border group-[.toast]:!border-transparent",
              "group-[.toast]:!bg-transparent group-[.toast]:!text-foreground/60",
              "group-[.toast]:!opacity-100 group-[.toast]:!transition-colors",
              "hover:!bg-secondary hover:!text-foreground",
              "group-[.error]:!text-destructive-foreground/80",
              "group-[.error]:hover:!bg-destructive-foreground/15",
              "group-[.error]:hover:!text-destructive-foreground",
              "[&_svg]:!size-4",
            ].join(" "),
            error:
              "error group-[.toaster]:!bg-destructive group-[.toaster]:!text-destructive-foreground group-[.toaster]:!border-destructive [&_[data-title]]:!text-destructive-foreground [&_[data-description]]:!text-destructive-foreground/85",
          },
        }}
        {...props}
      />
      {showDismissAll ? (
        <button
          type="button"
          onClick={() => sonnerToast.dismiss()}
          aria-label={t("Dismiss all")}
          // Sits just above the toast stack, which is pushed down to make room.
          // `pointer-events-auto` + `z-[101]` for the same reasons the toasts
          // need them: clickable above a modal dialog's `body{pointer-events:none}`
          // and painting above the toast stack (`z-100`).
          className="pointer-events-auto korvin-no-drag fixed right-[var(--layout-pad)] top-[calc(var(--panel-inset)+var(--page-head-h)+0.75rem)] z-[101] inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground shadow-lg transition-colors duration-fast ease-korvin hover:bg-secondary"
        >
          <X className="h-3.5 w-3.5" />
          <span>
            {t("Dismiss all")} ({toasts.length})
          </span>
        </button>
      ) : null}
    </>
  );
};

export { SonnerToaster };
