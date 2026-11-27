import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  // Keyboard focus is the global cobalt outline (index.css), not a ring here.
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-body text-[0.8125rem] font-medium leading-none tracking-[-0.01em] transition-[color,background-color,border-color,box-shadow,opacity] duration-fast ease-korvin disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:align-middle",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary-hover",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border-input bg-card text-foreground shadow-xs hover:bg-secondary",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-border",
        ghost:
          "border-transparent bg-transparent text-foreground hover:bg-secondary",
        transparent:
          "border-transparent bg-transparent text-foreground hover:bg-transparent",
        link: "border-transparent bg-transparent text-primary shadow-none underline-offset-4 hover:underline",
        success: "bg-success text-white hover:bg-success/90",
      },
      size: {
        default: "h-[var(--control-h)] px-3",
        sm: "h-10 px-3 text-xs lg:h-7 lg:px-2.5",
        lg: "h-10 px-4 text-sm",
        /** Fixed-width button for settings card headers — full-width on mobile, 15 rem on sm+. */
        "settings-action": "h-[var(--control-h)] px-3 w-full sm:w-[15rem] sm:min-w-[15rem]",
        /** Fixed-width compact button for inline settings rows — full-width on mobile, 10 rem on sm+. */
        "settings-inline": "h-10 px-3 text-xs w-full sm:h-8 sm:w-[10rem] sm:min-w-[10rem] sm:px-2.5",
        icon: "h-[var(--control-h)] w-[var(--control-h)] px-0",
        "icon-sm": "h-10 w-10 px-0 lg:h-7 lg:w-7",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
