import { Badge } from "@/components/ui/badge";
import type { Tone } from "@/components/ui/tone";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export type StatusOption<T extends string> = {
  value: T;
  label: string;
  /** The status's badge tone. Colour means the status and nothing else. */
  tone?: Tone;
  /** Shown but not pickable from here (a status only its own action reaches). */
  disabled?: boolean;
};

interface StatusSelectProps<T extends string> {
  value: T;
  options: StatusOption<T>[];
  onChange: (next: T) => void;
  /** Names the control, e.g. "Status". */
  label: string;
  disabled?: boolean;
  className?: string;
}

/**
 * A record's status in a table row: it reads as the status badge and opens a
 * menu to move the record to another status. One line tall, so the row stays
 * a single line.
 */
export function StatusSelect<T extends string>({ value, options, onChange, label, disabled, className }: StatusSelectProps<T>) {
  const current = options.find((option) => option.value === value);
  return (
    <Select value={value} onValueChange={(next) => next !== value && onChange(next as T)} disabled={disabled}>
      <SelectTrigger
        aria-label={label}
        // Stops a row's own click (a table with onRowClick) from firing under the menu.
        onClick={(event) => event.stopPropagation()}
        className={cn(
          "relative h-7 w-auto gap-1 border-transparent bg-transparent px-1 shadow-none before:absolute before:-inset-0.5 before:content-[''] hover:border-transparent hover:bg-fill-hover data-[state=open]:border-transparent data-[state=open]:bg-secondary",
          className,
        )}
      >
        <Badge tone={current?.tone ?? "neutral"}>{current?.label ?? value}</Badge>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
