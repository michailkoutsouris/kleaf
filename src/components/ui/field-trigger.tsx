import * as React from "react";

import type { PhosphorIcon } from "@/components/ui/phosphor-icons";

import { useFieldControl } from "@/components/ui/field";
import { CaretDownIcon } from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/* The one look of a control that opens a list or a calendar: the select, the
   date pickers, the entity picker, the country and currency pickers. It is an
   input's box (height, edge, radius, fill, padding, text) with the value on the
   left and one quiet icon on the right. States: hover strengthens the edge, focus
   and an open popover draw the focus edge, invalid the red one, disabled half
   opacity, and a trigger with no value shows its placeholder in the subtle text.
   A bare icon in the value is 16px; the :where() keeps that rule weaker than
   any icon that sizes itself (a status Badge's 12px). */
export const FIELD_TRIGGER_CLASS =
  "kleaf-field-control flex h-[var(--control-h)] w-full items-center justify-between gap-2 rounded-md border border-input bg-input px-[var(--control-px)] py-0 text-left text-sm font-normal text-foreground transition-[background-color,border-color,box-shadow,color] duration-fast ease-kleaf focus:outline-none data-[state=open]:border-ring disabled:cursor-not-allowed disabled:opacity-50 data-[placeholder]:text-subtle [:where(&)_svg]:size-4 [:where(&)_svg]:shrink-0";

/** The trigger's right-hand icon: the chevron of a list, the calendar of a date. */
export const FIELD_TRIGGER_ICON_CLASS = "h-4 w-4 shrink-0 opacity-50";

interface FieldTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** The right-hand icon component. @default ChevronDown */
  icon?: PhosphorIcon;
  /** No value yet: the text shows muted. */
  placeholder?: boolean;
}

/** A button with the field-trigger look, for a popover (PopoverTrigger asChild). Its Field names it and marks it invalid. */
export const FieldTrigger = React.forwardRef<HTMLButtonElement, FieldTriggerProps>(
  ({ className, children, icon: Icon = CaretDownIcon, placeholder, type = "button", ...props }, ref) => {
    const control = useFieldControl(props);
    return (
      <button
        ref={ref}
        type={type}
        data-placeholder={placeholder ? "" : undefined}
        className={cn(FIELD_TRIGGER_CLASS, className)}
        {...props}
        {...control}
      >
        {children}
        <Icon aria-hidden className={FIELD_TRIGGER_ICON_CLASS} />
      </button>
    );
  },
);
FieldTrigger.displayName = "FieldTrigger";
