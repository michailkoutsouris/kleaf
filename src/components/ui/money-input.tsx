import * as React from "react";

import { Input } from "@/components/ui/input";
import { useDiscreet } from "@/lib/formats";
import { cn } from "@/lib/utils";
import { getCurrencyInputSuffix } from "@/shared/currency";

interface MoneyInputProps extends React.ComponentPropsWithoutRef<"input"> {
  currencyCode?: string | null;
}

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      currencyCode,
      className,
      type = "number",
      ...props
    },
    ref,
    ) => {
      // Discreet mode seals a price field: dots for its value, and nothing to type.
      const discreet = useDiscreet();
      const resolvedSuffix = getCurrencyInputSuffix(currencyCode);
      const suffixSpace = resolvedSuffix
        ? `${Array.from(resolvedSuffix).length}em`
        : "0px";

      return (
        <div
          className="kleaf-money-field relative w-full"
          style={{ "--currency-symbol-width": suffixSpace } as React.CSSProperties}
          data-number-field={type === "number" && !discreet ? "" : undefined}
          data-money-input=""
        >
          <Input
            ref={ref}
            type={type}
            className={cn(resolvedSuffix && "kleaf-money-input", className)}
            {...props}
            {...(discreet ? { type: "password", readOnly: true, autoComplete: "off", placeholder: undefined } : {})}
          />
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
