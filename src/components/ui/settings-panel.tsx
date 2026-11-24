import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { SectionHeader } from "@/components/ui/section-header";
import { cn } from "@/lib/utils";

/* ── THE settings surface ─────────────────────────────────────────────
   Settings pages are a stack of SECTIONS, not a stack of Cards. Each
   section is a SectionHeader over one bordered PANEL, and the panel is a
   list of ROWS: label + description on the left, the control on the
   right, hairline-separated. Reference: the public-booking settings tab
   (`settings/BookingSettingsCard.tsx`).

   Use `stacked` for a row whose control is too wide to sit beside its
   label (pickers, previews, editors) — the control then spans the full
   width underneath. Wrap the whole page in <SettingsStack>. */

const SettingsStack = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("space-y-8", className)} {...props} />
));
SettingsStack.displayName = "SettingsStack";

// `title` is our slot (any node), not the HTML tooltip attribute.
type SettingsSectionProps = Omit<
  React.HTMLAttributes<HTMLElement>,
  "title"
> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Section-level actions (e.g. a Save button), right-aligned in the header. */
  actions?: React.ReactNode;
};

const SettingsSection = React.forwardRef<HTMLElement, SettingsSectionProps>(
  ({ title, description, actions, className, children, ...props }, ref) => (
    <section ref={ref} className={cn("space-y-3", className)} {...props}>
      <SectionHeader
        title={title}
        description={description}
        actions={actions}
      />
      {children}
    </section>
  ),
);
SettingsSection.displayName = "SettingsSection";

const SettingsPanel = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "overflow-hidden rounded-lg border border-border bg-card",
      className,
    )}
    {...props}
  />
));
SettingsPanel.displayName = "SettingsPanel";

type SettingsRowProps = Omit<React.HTMLAttributes<HTMLDivElement>, "title"> & {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Control spans the full width under the label instead of sitting beside it. */
  stacked?: boolean;
  /** Widen the control column (12→20rem min) for full-width text fields whose
   *  value would otherwise be clipped at the default width — e.g. an email
   *  address. The control stays beside the label; only its column grows. */
  wideControl?: boolean;
  /** Classes for the control side only. */
  controlClassName?: string;
};

const SettingsRow = React.forwardRef<HTMLDivElement, SettingsRowProps>(
  (
    {
      title,
      description,
      stacked = false,
      wideControl = false,
      className,
      controlClassName,
      children,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      className={cn(
        "grid gap-4 border-b border-border px-4 py-4 last:border-b-0 sm:px-5",
        stacked
          ? "grid-cols-1"
          : cn(
              "sm:items-center",
              wideControl
                ? "sm:grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]"
                : "sm:grid-cols-[minmax(0,1fr)_minmax(12rem,20rem)]",
            ),
        className,
      )}
      {...props}
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold">{title}</p>
        {description ? (
          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {/* Non-wide controls hug the right edge (buttons, switches, selects).
          wideControl STRETCHES the cell so a w-full text field fills the whole
          wide column — justify-self-end would otherwise shrink the cell back to
          the input's default ~20ch width, re-clipping the value. */}
      <div
        className={cn(
          !stacked && (wideControl ? "sm:w-full" : "sm:justify-self-end"),
          controlClassName,
        )}
      >
        {children}
      </div>
    </div>
  ),
);
SettingsRow.displayName = "SettingsRow";

type SettingsEmptyStateProps = React.HTMLAttributes<HTMLDivElement> & {
  /** Domain icon for the section (passkey fingerprint, 2FA shield, …). */
  icon?: React.ComponentType<{ className?: string }>;
};

/** The placeholder a settings section shows in place of its panel when there
 *  is nothing to list yet. Border is DASHED so it reads as "nothing here
 *  yet" rather than as a filled-in panel of content. */
const SettingsEmptyState = React.forwardRef<
  HTMLDivElement,
  SettingsEmptyStateProps
>(({ icon: Icon, className, children, ...props }, ref) => (
  <Alert ref={ref} className={cn("border-dashed", className)} {...props}>
    <div className="flex items-center gap-3">
      {Icon ? (
        <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      ) : null}
      <AlertDescription className="flex-1">{children}</AlertDescription>
    </div>
  </Alert>
));
SettingsEmptyState.displayName = "SettingsEmptyState";

export {
  SettingsEmptyState,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
  SettingsStack,
};
