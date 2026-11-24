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

      return (
        <div className={cn("relative w-full", containerClassName)}>
          <Input
            ref={ref}
            type={type}
            className={cn("pr-10", className)}
            {...props}
          />
          <span className="pointer-events-none absolute inset-y-0 right-[var(--control-px)] inline-flex items-center text-sm text-muted-foreground">
            {resolvedSuffix}
          </span>
        </div>
      );
    },
  );

MoneyInput.displayName = "MoneyInput";
