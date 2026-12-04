import * as React from "react";

import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface ColorInputProps {
  /** The id of the hex field, for the `FieldLabel` above it. */
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Names both controls when there is no visible label. */
  "aria-label"?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * A colour the person gives to their own data (a calendar, an event, a staff
 * member): the swatch opens the system picker and the field takes a hex code.
 */
const ColorInput = React.forwardRef<HTMLInputElement, ColorInputProps>(
  ({ id, value, onChange, disabled, className, "aria-label": ariaLabel }, ref) => (
    <div className={cn("flex items-center gap-2", className)}>
      <input
        type="color"
        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        // The FieldLabel points at the hex field; the swatch needs its own name.
        aria-label={ariaLabel ?? t("Color")}
        tabIndex={-1}
        className="kleaf-field-control h-[var(--control-h)] w-10 shrink-0 cursor-pointer rounded-md border border-input bg-input p-1 transition-colors duration-fast ease-kleaf disabled:cursor-not-allowed disabled:opacity-50"
      />
      <Input
        ref={ref}
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-label={id ? undefined : ariaLabel}
        maxLength={7}
        spellCheck={false}
        className="font-mono"
      />
    </div>
  ),
);
ColorInput.displayName = "ColorInput";

export { ColorInput };
