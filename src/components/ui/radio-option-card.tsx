import type { ComponentType } from "react";

import { cn } from "@/lib/utils";

/**
 * A single selectable option rendered as a card: a neutral icon tile, a title
 * and a description. The card has three states: at rest, the hover wash, and
 * selected (an accent edge on the selected wash). No radio dot.
 *
 * Wrap a set of these in a `<div role="radiogroup">`.
 */
export interface RadioOptionCardProps {
  selected: boolean;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
  onSelect: () => void;
}

export function RadioOptionCard({ selected, icon: Icon, title, description, onSelect }: RadioOptionCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-md border p-3 text-left transition-colors duration-fast ease-kleaf",
        selected ? "border-accent-ink bg-fill-selected" : "border-border bg-transparent hover:bg-fill-hover",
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
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}
