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
  /** Icon-badge tone classes (`ACTION_TONES`) — the only place colour lives. */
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

/**
 * Icon-badge tones for an option, by what the action means (never by module):
 * `neutral` for a plain step, `info` for the one that moves the record on,
 * `success`, `warning` and `danger` for what their names say.
 */
export const ACTION_TONES = {
  neutral: "bg-secondary text-muted-foreground border-border",
  info: "bg-accent-soft text-primary-hover border-primary/20",
  success: "bg-success/10 text-success border-success/25",
  warning:
    "bg-[hsl(var(--warning-bg))] text-[hsl(var(--warning-foreground))] border-[hsl(var(--warning-border))]",
  danger: "bg-destructive/10 text-destructive border-destructive/25",
} as const;

interface ActionsDialogProps {
  open: boolean;
  onClose: () => void;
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
          <Button type="button" onClick={onSubmit} disabled={!canSubmit} loading={busy}>
            {submitIcon ?? <Check />}
            {submitLabel ?? t("Apply")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
