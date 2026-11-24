import type { ComponentType, ReactNode } from "react";

import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { RadioOptionCard } from "@/components/ui/radio-option-card";
import { Check, X } from "@/components/ui/phosphor-icons";
import type { OperationModuleId } from "@/lib/operation-modules";
import { t } from "@/lib/i18n";

/**
 * ActionsDialog — THE universal "pick an action for this record" dialog.
 *
 * The look and interaction come from the order-status actions on the Orders
 * tab: eyebrow-titled sections of `RadioOptionCard`s (accent icon badge, title,
 * description — disabled options stay visible and explain why), select one,
 * commit via the footer's Cancel/Apply pair. Selection is controlled by the
 * caller so it can be seeded from the record (e.g. the current payment status).
 *
 * Built on `FormDialogShell`, so Escape closes and Enter applies for free, and
 * the footer buttons carry the standard icons + key hints. Use this for every
 * row-level "…actions" dialog (orders, expenses/payment, quotes, …) instead of
 * hand-rolling option lists.
 */

export type ActionsDialogOption = {
  key: string;
  icon: ComponentType<{ className?: string }>;
  /** Icon-badge accent classes (bg/text/border) — the only place colour lives. */
  accent: string;
  title: string;
  description: string;
  /** Default true. Disabled options grey out and show `reason` instead. */
  enabled?: boolean;
  /** Shown in place of the description while the option is unavailable. */
  reason?: string;
  /** Extra content inside the card, revealed while this option is selected
   *  (e.g. the partial-payment slider). */
  children?: ReactNode;
};

export type ActionsDialogSection = {
  key: string;
  /** Optional eyebrow heading; omit for a single untitled list. */
  title?: string;
  options: ActionsDialogOption[];
};

/** Icon-badge accents shared by every actions dialog (colour lives here only). */
export const ACTION_ACCENTS = {
  slate:
    "bg-slate-500/10 text-slate-600 border-slate-500/30 dark:text-slate-400",
  amber:
    "bg-amber-500/10 text-amber-600 border-amber-500/30 dark:text-amber-400",
  emerald:
    "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 dark:text-emerald-400",
  sky: "bg-sky-500/10 text-sky-600 border-sky-500/30 dark:text-sky-400",
  indigo:
    "bg-indigo-500/10 text-indigo-600 border-indigo-500/30 dark:text-indigo-400",
  violet:
    "bg-violet-500/10 text-violet-600 border-violet-500/30 dark:text-violet-400",
  rose: "bg-rose-500/10 text-rose-600 border-rose-500/30 dark:text-rose-400",
} as const;

interface ActionsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Page accent + icon beside the title (same as FormDialogShell). */
  module?: OperationModuleId;
  title: ReactNode;
  /** Status badge rendered beside the title. */
  badge?: { label: string; variant?: BadgeProps["variant"] };
  /** Usually the record's public id. */
  description?: ReactNode;
  sections: ActionsDialogSection[];
  /** Controlled selection — seed it from the record where that makes sense. */
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** Commit the selected action. Only called with an enabled option selected. */
  onSubmit: () => void;
  /** Disables options + footer while a mutation is in flight. */
  busy?: boolean;
  /** Footer primary label/icon — defaults to Apply / check mark. */
  submitLabel?: string;
  submitIcon?: ReactNode;
  /** Footer cancel label — defaults to Cancel. */
  cancelLabel?: string;
  /** Render a loading body + Close-only footer until the record arrives. */
  loading?: boolean;
  contentClassName?: string;
  "aria-label"?: string;
}

export function ActionsDialog({
  open,
  onClose,
  module,
  title,
  badge,
  description,
  sections,
  selectedKey,
  onSelect,
  onSubmit,
  busy = false,
  submitLabel,
  submitIcon,
  cancelLabel,
  loading = false,
  contentClassName = "sm:max-w-lg",
  "aria-label": ariaLabel,
}: ActionsDialogProps) {
  const options = sections.flatMap((section) => section.options);
  const selected = options.find((option) => option.key === selectedKey) ?? null;
  const canSubmit = Boolean(selected && selected.enabled !== false) && !busy;

  if (loading) {
    return (
      <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
        <FormDialogShell
          module={module}
          contentClassName={contentClassName}
          allowDismiss
        >
          <div className="korvin-dialog-empty p-6 text-sm">{t("Loading…")}</div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? onClose() : undefined)}>
      <FormDialogShell
        module={module}
        contentClassName={contentClassName}
        allowDismiss
        title={
          badge ? (
            <span className="inline-flex items-center gap-2">
              {title}
              <Badge variant={badge.variant ?? "outline"}>{badge.label}</Badge>
            </span>
          ) : (
            title
          )
        }
        description={description}
      >
        <div
          className="space-y-5"
          role="radiogroup"
          aria-label={ariaLabel ?? (typeof title === "string" ? title : undefined)}
        >
          {sections.map((section) =>
            section.options.length ? (
              <div key={section.key} className="space-y-2">
                {section.title ? (
                  <div className="korvin-eyebrow">{section.title}</div>
                ) : null}
                <div className="space-y-2">
                  {section.options.map((option) => {
                    const enabled = option.enabled !== false && !busy;
                    const active = selectedKey === option.key;
                    return (
                      <RadioOptionCard
                        key={option.key}
                        selected={active}
                        disabled={!enabled}
                        icon={option.icon}
                        accent={option.accent}
                        title={option.title}
                        description={
                          option.enabled === false
                            ? (option.reason ?? option.description)
                            : option.description
                        }
                        onSelect={() => onSelect(option.key)}
                      >
                        {active ? option.children : null}
                      </RadioOptionCard>
                    );
                  })}
                </div>
              </div>
            ) : null,
          )}
        </div>

        <FormDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={busy}
          >
            <X />
            {cancelLabel ?? t("Cancel")}
          </Button>
          <Button type="button" onClick={onSubmit} disabled={!canSubmit}>
            {submitIcon ?? <Check />}
            {submitLabel ?? t("Apply")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
