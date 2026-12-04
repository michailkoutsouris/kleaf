import * as React from "react";
import * as TogglePrimitive from "@radix-ui/react-toggle";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/* THE pressed toggle: a button that stays on (`pressed`, aria-pressed).
   States, one place: rest is quiet text, hover the hover wash, on the
   selected wash with the heading colour; focus is the global outline;
   disabled half opacity. A row of them (weekdays, presets, staff) is a
   `role="group"` of Toggles; one choice out of a few is a SegmentedControl. */
const toggleVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent text-control font-normal leading-none text-muted-foreground transition-[color,background-color,border-color] duration-fast ease-kleaf hover:bg-fill-hover hover:text-foreground data-[state=on]:bg-fill-selected data-[state=on]:text-heading disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "",
        /** With an edge, for a toggle that sits among outline buttons. */
        outline: "border-border-strong",
      },
      size: {
        default: "h-[var(--control-h)] px-3",
        sm: "h-7 px-2.5 text-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

const Toggle = React.forwardRef<
  React.ElementRef<typeof TogglePrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants>
>(({ className, variant, size, ...props }, ref) => (
  <TogglePrimitive.Root ref={ref} className={cn(toggleVariants({ variant, size, className }))} {...props} />
));

Toggle.displayName = TogglePrimitive.Root.displayName;

export { Toggle, toggleVariants };
