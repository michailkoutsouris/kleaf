import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { PageSection } from "@/components/ui/section-header";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* Settings pages are a stack of SECTIONS, not a stack of Cards. Each
   section is a SectionHeader over one bordered PANEL, and the panel is a
   list of ROWS: label + description on the left, the control on the
   right, hairline-separated. Reference: the appointments page's
   schedule-settings tab (`features/appointments/ScheduleSettingsCard.tsx`).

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

/** A settings section is a page section: a `SectionHeader` over one panel. */
const SettingsSection = PageSection;

const SettingsPanel = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "kleaf-frame overflow-hidden",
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
};

const SettingsRow = React.forwardRef<HTMLDivElement, SettingsRowProps>(
  (
    {
      title,
      description,
      stacked = false,
      wideControl = false,
      className,
      children,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      data-settings-row=""
      className={cn(
        "grid gap-4 border-b border-border px-5 py-4 last:border-b-0",
        stacked
          ? "grid-cols-1"
          : cn(
              "items-center",
              wideControl
                ? "grid-cols-[minmax(0,1fr)_minmax(20rem,28rem)]"
                : "grid-cols-[minmax(0,1fr)_minmax(12rem,20rem)]",
            ),
        className,
      )}
      {...props}
    >
      {/* Stacked, the label sits over the control: in by the control's corner. */}
      <div className={cn("space-y-1", stacked && "px-[var(--radius-md)]")}>
        <p className="text-sm font-medium text-heading">{title}</p>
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
      <div className={cn(!stacked && (wideControl ? "w-full" : "justify-self-end"))}>
        {children}
      </div>
    </div>
  ),
);
SettingsRow.displayName = "SettingsRow";

type SettingsEmptyStateProps = React.HTMLAttributes<HTMLDivElement> & {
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

/**
 * A settings section's Save action, the same in every section: live once
 * something changed (`dirty`) and nothing is wrong (`invalid`), busy while it
 * saves, named after its section for screen readers. A section the owner edits
 * in place passes `onDiscard`, which adds Discard changes while it is dirty.
 * In a section whose fields are a `<form>`, `form` submits it.
 */
function SettingsSaveButton({
  section,
  dirty,
  saving,
  invalid = false,
  onSave,
  onDiscard,
  form,
}: {
  section: string;
  dirty: boolean;
  saving: boolean;
  invalid?: boolean;
  onSave?: () => void;
  onDiscard?: () => void;
  form?: string;
}) {
  return (
    <>
      {onDiscard && dirty ? (
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          <XIcon />
          {t("Discard changes")}
        </Button>
      ) : null}
      <Button
        type={form ? "submit" : "button"}
        form={form}
        onClick={onSave}
        disabled={!dirty || invalid || saving}
        loading={saving}
        loadingLabel={t("Saving…")}
        aria-label={t("Save {{section}}", { section })}
      >
        <FloppyDiskIcon />
        {t("Save")}
      </Button>
    </>
  );
}

export {
  SettingsEmptyState,
  SettingsSaveButton,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
  SettingsStack,
};
