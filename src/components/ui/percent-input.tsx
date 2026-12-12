import * as React from "react";

import { NumberInput } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PERCENT } from "@/shared/rounding";

type PercentInputProps = Omit<React.ComponentPropsWithoutRef<"input">, "type">;

/**
 * THE percent field: a number with a "%" after it, 0 to 100 unless a field
 * says otherwise (a price list's adjustment runs from -100). Its label names
 * what it is ("Discount"), never the "%".
 */
export const PercentInput = React.forwardRef<HTMLInputElement, PercentInputProps>(
  ({ min = PERCENT.min, max = PERCENT.max, step = "any", className, ...props }, ref) => (
    // The money field's layout, with "%" where the currency symbol goes.
    <div className="kleaf-money-field relative w-full" style={{ "--currency-symbol-width": "1em" } as React.CSSProperties} data-number-field="">
      <NumberInput ref={ref} inputMode="decimal" min={min} max={max} step={step} className={cn("kleaf-money-input", className)} {...props} />
      <span className="kleaf-money-suffix pointer-events-none absolute inset-y-0 inline-flex items-center text-sm text-muted-foreground">%</span>
    </div>
  ),
);
PercentInput.displayName = "PercentInput";
