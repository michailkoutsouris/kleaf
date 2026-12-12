import * as React from "react";

import { Input, NumberInput } from "@/components/ui/input";
import { useBusiness } from "@/context/BusinessContext";
import { useDiscreet } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { MONEY_MAX, getCurrencyInputSuffix } from "@/shared/currency";

interface MoneyInputProps extends Omit<React.ComponentPropsWithoutRef<"input">, "type"> {
  /** The amount's currency, for its suffix; the business currency when left out. */
  currencyCode?: string | null;
}

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      currencyCode,
      className,
      // Every amount is zero or more, takes cents and stops at the shared ceiling, unless a field says otherwise.
      min = 0,
      max = MONEY_MAX,
      step = "0.01",
      ...props
    },
    ref,
    ) => {
      // Discreet mode seals a price field: dots for its value, and nothing to type.
      const discreet = useDiscreet();
      const business = useBusiness();
      const resolvedSuffix = getCurrencyInputSuffix(currencyCode === undefined ? business.currencyCode : currencyCode);
      const suffixSpace = resolvedSuffix
        ? `${Array.from(resolvedSuffix).length}em`
        : "0px";

      return (
        <div
          className="kleaf-money-field relative w-full"
          style={{ "--currency-symbol-width": suffixSpace } as React.CSSProperties}
          data-number-field={discreet ? undefined : ""}
        >
          {discreet ? (
            <Input
              ref={ref}
              className={cn(resolvedSuffix && "kleaf-money-input", className)}
              {...props}
              min={min}
              max={max}
              step={step}
              type="password"
              readOnly
              autoComplete="off"
              placeholder={undefined}
            />
          ) : (
            <NumberInput
              ref={ref}
              className={cn(resolvedSuffix && "kleaf-money-input", className)}
              min={min}
              max={max}
              step={step}
              {...props}
            />
          )}
          {resolvedSuffix ? (
            <span className="kleaf-money-suffix pointer-events-none absolute inset-y-0 inline-flex items-center whitespace-nowrap text-sm text-muted-foreground">
              {resolvedSuffix}
            </span>
          ) : null}
        </div>
      );
    },
  );

MoneyInput.displayName = "MoneyInput";
