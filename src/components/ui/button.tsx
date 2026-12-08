import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { useHoldButton } from "@/components/ui/hold-button";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/* States, one place (DESIGN.md, "States"):
   - hover: the neutral wash (`bg-fill-hover`), or the primary's brighter green;
   - pressed / selected / open (`aria-pressed`, `data-state="on|open"`): the
     selected wash (`bg-fill-selected`);
   - active: the button gives a little (scale 0.97), within 90ms;
   - focus-visible: the global outline (index.css), never a ring here;
   - disabled: half opacity, no pointer;
   - loading: `loading` puts a spinner in the leading icon's place (or shows
     `loadingLabel` when the caller gives one), sets aria-busy and stops a
     second click.
   Hit areas: a control is 32px tall; the primary action and the 28px icon
   button reach further through an invisible ::before (40px and 32px). */
const SELECTED = "aria-pressed:bg-fill-selected data-[state=on]:bg-fill-selected data-[state=open]:bg-fill-selected";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent font-body text-control font-normal leading-none tracking-body transition-[color,background-color,border-color,box-shadow,opacity,transform] duration-fast ease-kleaf active:scale-[0.97] active:duration-instant disabled:pointer-events-none disabled:opacity-50 aria-[busy=true]:cursor-progress [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:align-middle",
  {
    variants: {
      variant: {
        default:
          "relative bg-primary font-medium text-primary-foreground shadow-action before:absolute before:-inset-1 before:content-[''] hover:bg-primary-hover",
        destructive:
          "bg-destructive font-medium text-destructive-foreground hover:bg-destructive/90",
        outline:
          `border-border-strong bg-transparent text-foreground hover:bg-fill-hover ${SELECTED}`,
        secondary:
          `bg-secondary text-secondary-foreground hover:bg-secondary-hover ${SELECTED}`,
        ghost:
          `bg-transparent text-foreground hover:bg-fill-hover ${SELECTED}`,
        /** A ghost whose text stays muted until the pointer is on it: the shell's and a panel's tool buttons. */
        quiet:
          `bg-transparent text-muted-foreground hover:bg-fill-hover hover:text-foreground focus-visible:text-foreground ${SELECTED} aria-pressed:text-foreground data-[state=open]:text-foreground`,
        /** A quiet button for a removing action among others (a table row's delete): muted at rest, red text and wash under the pointer. */
        "quiet-danger":
          `bg-transparent text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:text-destructive ${SELECTED}`,
        /** A removing action that is not the dialog's hold-to-delete: red text, a red wash under the pointer. */
        danger:
          "bg-transparent text-destructive hover:bg-destructive/10 aria-pressed:bg-destructive/10 data-[state=open]:bg-destructive/10",
        /** The button that opens the search (the top bar's): a sunken box with a hairline edge, text muted until hovered. */
        search:
          `border-hairline border-border bg-fill-sunken text-muted-foreground hover:bg-fill-hover hover:text-foreground ${SELECTED}`,
        link: "bg-transparent text-accent-text shadow-none underline-offset-4 hover:underline",
      },
      size: {
        default: "h-[var(--control-h)] px-3",
        sm: "relative h-7 px-2.5 text-xs before:absolute before:-inset-0.5 before:content-['']",
        icon: "h-[var(--control-h)] w-[var(--control-h)] px-0",
        "icon-sm": "relative h-7 w-7 px-0 before:absolute before:-inset-0.5 before:content-['']",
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
  loadingLabel?: string;
  /**
   * The tooltip (TooltipLayer). An icon-only button shows its `aria-label`
   * without being asked; pass text to give any button one, or `false` for none.
   */
  tooltip?: string | false;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, holdToConfirm, holdLabel, loading = false, loadingLabel, tooltip, disabled, children, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    const isHoldAction = !asChild && Boolean(holdToConfirm);
    const hold = useHoldButton(isHoldAction && !loading, disabled);
    const label = isHoldAction ? holdLabel ?? t("Hold to confirm") : undefined;
    // The caller's own words for the running action, if any; otherwise the button keeps its label.
    const busyLabel = loading ? loadingLabel : undefined;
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
        aria-label={busyLabel && (iconOnly || props["aria-label"]) ? busyLabel : label ?? props["aria-label"]}
        {...hold}
      >
        {/* A Slot takes exactly one child, so an asChild button draws no spinner of its own. */}
        {asChild ? (
          children
        ) : (
          <>
            {loading ? <LoadingSpinner /> : null}
            {busyLabel && !iconOnly ? <span>{busyLabel}</span> : <>{children}{label}</>}
          </>
        )}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
