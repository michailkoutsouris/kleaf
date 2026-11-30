import * as React from "react";

import type { Icon as PhosphorIcon } from "@phosphor-icons/react";

import { ChevronDown } from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";

/* The one look of a control that opens a list or a calendar: the select, the
   date pickers, the entity picker, the country and currency pickers. It is an
   input's box (height, edge, radius, fill, padding, text) with the value on the
   left and one quiet icon on the right. States: hover darkens the edge, focus
   and an open popover draw the cobalt edge, invalid the red one, disabled half
   opacity, and a trigger with no value shows its placeholder muted. */
export const FIELD_TRIGGER_CLASS =
  "korvin-field-control flex h-[var(--control-h)] w-full items-center justify-between gap-2 rounded-md border border-input bg-input px-[var(--control-px)] py-0 text-left text-sm font-normal text-foreground transition-[border-color,box-shadow,color] duration-fast ease-korvin hover:border-muted-foreground focus:outline-none data-[state=open]:border-ring aria-[invalid=true]:hover:border-destructive disabled:cursor-not-allowed disabled:opacity-50 data-[placeholder]:text-muted-foreground";

/** The trigger's right-hand icon: the chevron of a list, the calendar of a date. */
export const FIELD_TRIGGER_ICON_CLASS = "h-4 w-4 shrink-0 opacity-50";

interface FieldTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** The right-hand icon component. @default ChevronDown */
  icon?: PhosphorIcon;
  /** No value yet: the text shows muted. */
  placeholder?: boolean;
}

/** A button with the field-trigger look, for a popover (PopoverTrigger asChild). */
export const FieldTrigger = React.forwardRef<HTMLButtonElement, FieldTriggerProps>(
  ({ className, children, icon: Icon = ChevronDown, placeholder, type = "button", ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      data-placeholder={placeholder ? "" : undefined}
      className={cn(FIELD_TRIGGER_CLASS, className)}
      {...props}
    >
      {children}
      <Icon aria-hidden className={FIELD_TRIGGER_ICON_CLASS} />
    </button>
  ),
);
FieldTrigger.displayName = "FieldTrigger";
