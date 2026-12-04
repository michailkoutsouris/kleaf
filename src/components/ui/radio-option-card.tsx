import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A single selectable option rendered as a card: an accent-coloured icon badge,
 * a title and a description. The accent colour lives ONLY on the icon badge; the
 * card's own border + background use general tokens with three distinct states —
 * neutral (default), grey (hover), and primary (selected) — never the icon's
 * accent. No radio dot. Shared by the payment dialog and the order-actions
 * dialog so both read identically; each caller supplies its own icon accent.
 *
 * Wrap a set of these in a `<div role="radiogroup">`. Disabled cards are shown
 * greyed with their reason in place of the description, so the user still sees
 * why an action is unavailable.
 */
export interface RadioOptionCardProps {
  selected: boolean;
  disabled?: boolean;
  icon: ComponentType<{ className?: string }>;
  /** Icon-badge accent classes (bg/text/border) — the only place colour lives. */
  accent: string;
  title: string;
  description: string;
  onSelect: () => void;
  /** Card border + background when selected. Defaults to an accent edge on the selected wash;
   *  callers can override to test a different selected look. */
  selectedClassName?: string;
  /** Extra content revealed inside the card (e.g. a slider) — caller gates it. */
  children?: ReactNode;
}

export function RadioOptionCard({
  selected,
  disabled = false,
  icon: Icon,
  accent,
  title,
  description,
  onSelect,
  selectedClassName = "border-accent-ink bg-fill-selected",
  children,
}: RadioOptionCardProps) {
  return (
    <div
      className={cn(
        "rounded-md border transition-colors duration-fast ease-kleaf",
        selected
          ? selectedClassName
          : disabled
            ? "border-border bg-transparent"
            : "border-border bg-transparent hover:bg-fill-hover",
      )}
    >
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={disabled}
        onClick={onSelect}
        className={cn(
          "flex w-full items-start gap-3 p-3 text-left",
          "",
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border",
            disabled ? "kleaf-tone-neutral border-transparent" : accent,
          )}
        >
          <Icon className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">{title}</span>
          <span className="block text-xs text-muted-foreground">
            {description}
          </span>
        </span>
      </button>

      {children}
    </div>
  );
}
