"use client";

import * as React from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { getCurrencyInputSuffix } from "@/shared/currency";

interface MoneyInputProps extends React.ComponentPropsWithoutRef<"input"> {
  currencyCode?: string | null;
  containerClassName?: string;
  suffix?: string;
}

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      currencyCode,
      containerClassName,
      className,
      suffix,
      type = "number",
      ...props
    },
    ref,
    ) => {
      const resolvedSuffix = suffix || getCurrencyInputSuffix(currencyCode);
      const suffixSpace = resolvedSuffix
        ? `${Array.from(resolvedSuffix).length}em`
        : "0px";

      return (
        <div
          className={cn("korvin-money-field relative w-full", containerClassName)}
          style={{ "--currency-symbol-width": suffixSpace } as React.CSSProperties}
          data-number-field={type === "number" ? "" : undefined}
        >
          <Input
            ref={ref}
            type={type}
            className={cn(resolvedSuffix && "korvin-money-input", className)}
            {...props}
          />
          {resolvedSuffix ? (
            <span className="korvin-money-suffix pointer-events-none absolute inset-y-0 inline-flex items-center whitespace-nowrap text-sm text-muted-foreground">
              {resolvedSuffix}
            </span>
          ) : null}
        </div>
      );
    },
  );

MoneyInput.displayName = "MoneyInput";
