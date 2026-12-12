import type { ComponentType, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * A single selectable option rendered as a card: a neutral icon tile, a title
 * and a description. The card has three states: at rest, the hover wash, and
 * selected (an accent edge on the selected wash). No radio dot.
 *
 * Wrap a set of these in a `<div role="radiogroup">`. Disabled cards are shown
 * greyed with their reason in place of the description, so the user still sees
 * why an action is unavailable.
 */
export interface RadioOptionCardProps {
  selected: boolean;
  disabled?: boolean;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  onSelect: () => void;
  /** Extra content revealed inside the card (e.g. a slider) — caller gates it. */
  children?: ReactNode;
}

export function RadioOptionCard({
  selected,
  disabled = false,
  icon: Icon,
  title,
  description,
  onSelect,
  children,
}: RadioOptionCardProps) {
  return (
    <div
      className={cn(
        "rounded-md border transition-colors duration-fast ease-kleaf",
        selected
          ? "border-accent-ink bg-fill-selected"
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
          "disabled:cursor-not-allowed disabled:opacity-50",
        )}
      >
        <span
          aria-hidden="true"
          className="kleaf-tone-neutral mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-transparent"
        >
          <Icon className="size-4" />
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
