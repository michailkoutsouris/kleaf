import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { GlideHighlight } from "@/components/ui/glide-highlight";
import { CheckIcon, CaretDownIcon, CaretUpIcon } from "@/components/ui/phosphor-icons";

import { useFieldControl } from "@/components/ui/field";
import { FIELD_TRIGGER_CLASS, FIELD_TRIGGER_ICON_CLASS } from "@/components/ui/field-trigger";
import { cn } from "@/lib/utils";

// Radix refuses "" as an item value, so the none row carries this one and Select maps it back to "".
const NONE_VALUE = "\u0000none";
const SelectNoneContext = React.createContext<string | undefined>(undefined);

type SelectProps = React.ComponentProps<typeof SelectPrimitive.Root> & {
  /** A first row that picks nothing, reading this; "" is then its value both ways. */
  none?: string;
};

/** The select root. With `none` the list opens on a row of that label and "" is the none value. */
function Select({ none, value, onValueChange, ...props }: SelectProps) {
  if (none === undefined) return <SelectPrimitive.Root value={value} onValueChange={onValueChange} {...props} />;
  return (
    <SelectNoneContext.Provider value={none}>
      <SelectPrimitive.Root
        value={value === undefined ? undefined : value || NONE_VALUE}
        onValueChange={(next) => onValueChange?.(next === NONE_VALUE ? "" : next)}
        {...props}
      />
    </SelectNoneContext.Provider>
  );
}

const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => {
  const control = useFieldControl(props);
  return (
    <SelectPrimitive.Trigger
      ref={ref}
      className={cn(FIELD_TRIGGER_CLASS, "[&>span]:line-clamp-1", className)}
      {...props}
      {...control}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <CaretDownIcon className={FIELD_TRIGGER_ICON_CLASS} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
});
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <CaretUpIcon className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <CaretDownIcon className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", ...props }, ref) => {
  const none = React.useContext(SelectNoneContext);
  return (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        "kleaf-pop relative z-popup max-h-96 overflow-hidden kleaf-popup",
        position === "popper" &&
          // Size to the widest item (content), never narrower than the trigger,
          // capped at a logical max (and never past the viewport edge).
          "w-max min-w-[var(--radix-select-trigger-width)] max-w-[min(24rem,calc(100vw-1.5rem))] data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          "kleaf-glide relative p-1",
          position === "popper" && "w-full"
        )}
      >
        <GlideHighlight />
        {none !== undefined ? <SelectItem value={NONE_VALUE}>{none}</SelectItem> : null}
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
  );
});
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn("kleaf-option kleaf-option-inset w-full", className)}
    {...props}
  >
    <span className="kleaf-option-check">
      <SelectPrimitive.ItemIndicator>
        <CheckIcon className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>

    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

type SelectOption = {
  value: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
};

/** One item per option, such as a vocabulary's `options()`; an option's icon shows before its label. */
function SelectOptions({ options }: { options: readonly SelectOption[] }) {
  return options.map(({ value, label, icon: Icon, disabled }) => (
    <SelectItem key={value} value={value} disabled={disabled}>
      {Icon ? (
        <span className="inline-flex items-center gap-2">
          <Icon />
          {label}
        </span>
      ) : (
        label
      )}
    </SelectItem>
  ));
}

export { Select, SelectValue, SelectTrigger, SelectContent, SelectItem, SelectOptions };
