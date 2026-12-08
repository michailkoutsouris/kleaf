import * as React from "react";

import { CaretDownIcon, CaretUpIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const decimalsOf = (text: string) => {
  const [mantissa, exponent = "0"] = text.toLowerCase().split("e");
  return Math.min(20, Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent)));
};

/**
 * One step of a number field: one unit of the value's last digit (1 → 2, 3.56 → 3.57), or the
 * field's own step when that unit is not a whole number of them (a 0.25 or 5 step stays as is).
 */
export function stepValue(text: string, direction: 1 | -1, step: string, min: string, max: string) {
  const value = text.trim() === "" || !Number.isFinite(Number(text)) ? 0 : Number(text);
  const digit = 10 ** -decimalsOf(text.trim() === "" ? "0" : text);
  const declared = step === "any" ? NaN : Number(step || "1");
  const ratio = digit / declared;
  const unit = !(declared > 0) || Math.abs(ratio - Math.round(ratio)) < 1e-9 ? digit : declared;
  const low = min === "" ? -Infinity : Number(min);
  const high = max === "" ? Infinity : Number(max);
  // Keeps the digits it had, so 3.59 steps to 3.60 and on to 3.61.
  return Math.max(low, Math.min(high, value + direction * unit)).toFixed(Math.max(decimalsOf(String(unit)), decimalsOf(text || "0")));
}

// The prototype's setter, so React's value tracker sees the change and runs onChange.
const setNativeValue = (input: HTMLInputElement, value: string) =>
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);

const INPUT_CLASS =
  "kleaf-field-control flex h-[var(--control-h)] w-full px-[var(--control-px)] py-1.5 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-subtle focus-visible:border-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-fill-sunken disabled:opacity-60";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, ...props }, ref) => <input className={cn(INPUT_CLASS, className)} ref={ref} {...props} />,
);
Input.displayName = "Input";

/**
 * A number field: an Input of type number with its own stepper buttons and
 * arrow keys, which step by the value's last digit (stepValue).
 */
const NumberInput = React.forwardRef<HTMLInputElement, Omit<React.ComponentProps<"input">, "type">>(
  ({ className, ...props }, ref) => {
    function stepFrom(event: React.SyntheticEvent<HTMLElement>, direction: 1 | -1) {
      const input = event.currentTarget.closest(".kleaf-number-field")?.querySelector("input");
      if (!input || input.matches(":disabled") || input.readOnly) return;
      input.focus({ preventScroll: true });
      const previous = input.value;
      setNativeValue(input, stepValue(input.value, direction, input.step, input.min, input.max));
      if (input.value !== previous) input.dispatchEvent(new Event("input", { bubbles: true }));
    }

    return (
      <span className="kleaf-number-field">
        <input
          type="number"
          className={cn(INPUT_CLASS, "kleaf-number-input tabular-nums", className)}
          ref={ref}
          {...props}
          onKeyDown={(event) => {
            props.onKeyDown?.(event);
            if (event.defaultPrevented || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
            event.preventDefault();
            stepFrom(event, event.key === "ArrowUp" ? 1 : -1);
          }}
        />
        <span className="kleaf-number-stepper">
          <button
            type="button"
            tabIndex={-1}
            disabled={props.disabled || props.readOnly}
            aria-label={t("Increase value")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => stepFrom(event, 1)}
          >
            <CaretUpIcon aria-hidden="true" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            disabled={props.disabled || props.readOnly}
            aria-label={t("Decrease value")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => stepFrom(event, -1)}
          >
            <CaretDownIcon aria-hidden="true" />
          </button>
        </span>
      </span>
    );
  },
);
NumberInput.displayName = "NumberInput";

export { Input, NumberInput };
