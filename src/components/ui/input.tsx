import * as React from "react";

import { ChevronDown, ChevronUp } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const field = (
      <input
        type={type}
        className={cn(
          "kleaf-field-control flex h-[var(--control-h)] w-full rounded-md border border-input bg-input px-[var(--control-px)] py-1.5 text-sm text-foreground transition-[background-color,border-color,box-shadow,color] duration-fast ease-kleaf file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-subtle focus-visible:border-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-fill-sunken disabled:opacity-60",
          type === "number" && "kleaf-number-input tabular-nums",
          className,
        )}
        ref={ref}
        {...props}
      />
    );

    if (type !== "number") return field;

    function stepNumber(event: React.MouseEvent<HTMLButtonElement>, direction: 1 | -1) {
      const input = event.currentTarget.closest(".kleaf-number-field")?.querySelector("input");
      if (!input || input.matches(":disabled") || input.readOnly) return;
      input.focus({ preventScroll: true });

      const previous = input.value;
      if (input.step === "any") {
        // Match native arrow keys: a unit step from the current fractional value.
        const value = Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0;
        const [mantissa, exponent = "0"] = value.toString().split("e");
        const decimals = Math.min(100, Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)));
        const next = Number((value + direction).toFixed(decimals));
        const min = input.min === "" ? -Infinity : Number(input.min);
        const max = input.max === "" ? Infinity : Number(input.max);
        input.valueAsNumber = Math.max(min, Math.min(max, next));
      } else if (direction === 1) {
        input.stepUp();
      } else {
        input.stepDown();
      }
      if (input.value !== previous) {
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }

    return (
      <span className="kleaf-number-field">
        {field}
        <span className="kleaf-number-stepper">
          <button
            type="button"
            tabIndex={-1}
            disabled={props.disabled || props.readOnly}
            aria-label={t("Increase value")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => stepNumber(event, 1)}
          >
            <ChevronUp aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            disabled={props.disabled || props.readOnly}
            aria-label={t("Decrease value")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => stepNumber(event, -1)}
          >
            <ChevronDown aria-hidden="true" />
          </button>
        </span>
      </span>
    );
  },
);
Input.displayName = "Input";

export { Input };
