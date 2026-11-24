import * as React from "react";
import * as TogglePrimitive from "@radix-ui/react-toggle";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const toggleVariants = cva(
  "inline-flex items-center justify-center rounded-md border border-border-strong/70 bg-secondary/72 text-[0.78rem] font-semibold uppercase leading-none tracking-[0.08em] ring-offset-background transition-colors duration-fast ease-korvin hover:bg-secondary/88 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:border-primary/45 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
  {
    variants: {
      variant: {
        default: "",
        outline: "border-border bg-card hover:bg-secondary/72 data-[state=on]:border-border data-[state=on]:bg-border data-[state=on]:text-foreground",
      },
      size: {
        default: "h-[var(--control-h)] px-[max(0.95rem,var(--control-px))]",
        sm: "h-[calc(var(--control-h)-0.5rem)] px-[0.75rem] text-[0.73rem]",
        lg: "h-[calc(var(--control-h)+0.3rem)] px-[1.25rem] text-[0.84rem]",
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

export { toggleVariants };
