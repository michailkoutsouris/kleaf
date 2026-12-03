import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { useHoldButton } from "@/components/ui/hold-button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* States, one place (DESIGN.md, "States"):
   - hover: a neutral fill, or the primary's darker cobalt;
   - pressed: the button gives a little (scale 0.97), within 90ms;
   - focus-visible: the global cobalt outline (index.css), never a ring here;
   - disabled: half opacity, no pointer;
   - loading: `loading` swaps the leading icon for a spinner, sets aria-busy
     and stops a second click;
   - selected: `aria-pressed` or `data-state="on"` holds the neutral fill.
   Hit areas: a control is 32px tall; the primary action and the 28px icon
   button reach further through an invisible ::before (40px and 32px). */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-body text-[0.8125rem] font-medium leading-none tracking-[-0.01em] transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-fast ease-korvin active:scale-[0.97] active:duration-instant disabled:pointer-events-none disabled:opacity-50 aria-[busy=true]:cursor-progress [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:align-middle",
  {
    variants: {
      variant: {
        default:
          "relative bg-primary text-primary-foreground shadow-xs before:absolute before:-inset-1 before:content-[''] hover:bg-primary-hover",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border-border-strong bg-card text-foreground shadow-xs hover:bg-secondary aria-pressed:bg-secondary data-[state=on]:bg-secondary data-[state=open]:bg-secondary",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-border",
        ghost:
          "border-transparent bg-transparent text-foreground hover:bg-secondary aria-pressed:bg-secondary data-[state=on]:bg-secondary data-[state=open]:bg-secondary",
        transparent:
          "border-transparent bg-transparent text-foreground hover:bg-transparent",
        link: "border-transparent bg-transparent text-accent-ink shadow-none underline-offset-4 hover:underline",
        success: "bg-success text-white hover:bg-success/90",
      },
      size: {
        default: "h-[var(--control-h)] px-3",
        sm: "relative h-10 px-3 text-xs before:absolute before:-inset-0.5 before:content-[''] lg:h-7 lg:px-2.5",
        lg: "h-10 px-4 text-sm",
        /** Fixed-width button for settings card headers — full-width on mobile, 15 rem on sm+. */
        "settings-action": "h-[var(--control-h)] px-3 w-full sm:w-[15rem] sm:min-w-[15rem]",
        /** Fixed-width compact button for inline settings rows — full-width on mobile, 10 rem on sm+. */
        "settings-inline": "h-10 px-3 text-xs w-full sm:h-8 sm:w-[10rem] sm:min-w-[10rem] sm:px-2.5",
        icon: "h-[var(--control-h)] w-[var(--control-h)] px-0",
        "icon-sm": "relative h-10 w-10 px-0 before:absolute before:-inset-0.5 before:content-[''] lg:h-7 lg:w-7",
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
  holdToConfirm?: boolean;
  holdLabel?: string;
  /** The action is running: a spinner takes the leading icon's place and a second click does nothing. */
  loading?: boolean;
  /**
   * The tooltip (TooltipLayer). An icon-only button shows its `aria-label`
   * without being asked; pass text to give any button one, or `false` for none.
   */
  tooltip?: string | false;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, holdToConfirm, holdLabel, loading = false, tooltip, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const isHoldAction = !asChild && (holdToConfirm ?? variant === "destructive");
    const hold = useHoldButton(isHoldAction, disabled || loading);
    const label = isHoldAction
      ? holdLabel ?? (variant === "destructive" ? t("Hold to delete") : t("Hold to confirm"))
      : undefined;
    const iconOnly = size === "icon" || size === "icon-sm";
    const tip = tooltip ?? (iconOnly && !label && !props.title ? props["aria-label"] : undefined);
    return (
      <Comp
        className={cn(buttonVariants({ variant, size: iconOnly && label ? "sm" : size, className }), loading && "[&>svg]:hidden")}
        ref={ref}
        data-button-variant={variant ?? "default"}
        data-tip={tip || undefined}
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        {...props}
        aria-label={label ?? props["aria-label"]}
        {...hold}
      >
        {/* A Slot takes exactly one child, so an asChild button draws no spinner of its own. */}
        {asChild ? (
          children
        ) : (
          <>
            {loading ? <LoadingSpinner /> : null}
            {children}
            {label}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
