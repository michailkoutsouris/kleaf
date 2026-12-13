import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { CheckIcon, MinusIcon } from "@/components/ui/phosphor-icons";

import { cn } from "@/lib/utils";

/**
 * A checkbox. At rest it has a field's soft edge on a field's fill; under the
 * pointer the edge firms up; on (or partly on) it is filled with the "on"
 * colour and carries a bold tick (or a dash).
 */
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      // 16px to look at, 32px to hit.
      "peer relative grid h-4 w-4 shrink-0 place-items-center rounded-sm border border-input bg-input text-control-on-foreground transition-[background-color,border-color] duration-fast ease-kleaf before:absolute before:-inset-2 before:content-[''] data-[state=unchecked]:enabled:hover:border-control-edge data-[state=checked]:border-control-on data-[state=indeterminate]:border-control-on data-[state=checked]:bg-control-on data-[state=indeterminate]:bg-control-on aria-[invalid=true]:border-destructive disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className="grid place-items-center text-current">
      {props.checked === "indeterminate" ? (
        <MinusIcon weight="bold" className="size-3" />
      ) : (
        <CheckIcon weight="bold" className="size-3" />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export { Checkbox };
