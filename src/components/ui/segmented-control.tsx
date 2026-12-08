import { useRef, type ReactNode } from "react";

import { SlidingIndicator, useActiveBox } from "@/components/ui/sliding-indicator";
import { cn } from "@/lib/utils";

export type SegmentedControlItem<T extends string> = {
  value: T;
  label: string;
  content: ReactNode;
  disabled?: boolean;
};

type SegmentedControlProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  items: Array<SegmentedControlItem<T>>;
  ariaLabel: string;
  className?: string;
  /** For segments drawn as pictures (Preferences' appearance choices). */
  itemClassName?: string;
  /** Icon-only segments, as wide as they are tall. */
  square?: boolean;
  /** Across its container: the segments share the width. */
  fill?: boolean;
};

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  items,
  ariaLabel,
  className,
  itemClassName,
  square = false,
  fill = false,
}: SegmentedControlProps<T>) {
  const controlRef = useRef<HTMLDivElement>(null);
  const box = useActiveBox(controlRef, {
    active: '[role="radio"][aria-checked="true"]',
    items: '[role="radio"]',
    attributes: ["aria-checked"],
    deps: [items.length, value],
  });
  const tabbable = items.find((item) => item.value === value && !item.disabled)
    ?? items.find((item) => !item.disabled);

  return (
    <div
      ref={controlRef}
      className={cn(
        "relative inline-flex items-center gap-0.5 rounded-md bg-fill-sunken p-0.5",
        fill && "flex w-full",
        className,
      )}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const direction = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!direction && event.key !== "Home" && event.key !== "End") return;
        const enabled = items.filter((item) => !item.disabled);
        if (!enabled.length) return;
        const current = enabled.findIndex((item) => item.value === value);
        const index = event.key === "Home" ? 0
          : event.key === "End" ? enabled.length - 1
          : (current + (direction ?? 1) + enabled.length) % enabled.length;
        event.preventDefault();
        event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')[index]?.focus();
        onValueChange(enabled[index].value);
      }}
    >
      <SlidingIndicator box={box} className="kleaf-segment-indicator" />
      {items.map((item) => {
        const selected = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={tabbable === item ? 0 : -1}
            aria-label={item.label}
            data-tip={item.label}
            disabled={item.disabled}
            onClick={() => onValueChange(item.value)}
            className={cn(
              // One control high, with the track's 2px padding round the segments.
              "kleaf-segment relative z-10 flex h-[calc(var(--control-h)-0.25rem)] items-center justify-center gap-1.5 text-control transition-colors duration-fast ease-kleaf [&_svg]:size-4 [&_svg]:shrink-0",
              square ? "w-[calc(var(--control-h)-0.25rem)] p-0" : "px-2.5",
              fill && "min-w-0 flex-1",
              selected
                ? "font-medium text-heading"
                : "text-muted-foreground hover:bg-fill-hover hover:text-foreground",
              "disabled:cursor-not-allowed disabled:opacity-50",
              itemClassName,
            )}
          >
            {item.content}
          </button>
        );
      })}
    </div>
  );
}
