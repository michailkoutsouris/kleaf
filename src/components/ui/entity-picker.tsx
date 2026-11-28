import * as React from "react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { useFieldLabelId } from "@/components/ui/field";
import { Check, ChevronsUpDown } from "@/components/ui/phosphor-icons";
import { SearchableCommandPopover } from "@/components/ui/searchable-command-popover";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface EntityPickerOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string[];
  disabled?: boolean;
  leftAdornment?: React.ReactNode;
}

interface EntityPickerProps {
  options: EntityPickerOption[];
  value?: string;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  allowClear?: boolean;
  clearLabel?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  align?: "start" | "center" | "end";
  /** The trigger's id, so a FieldLabel names it and a form can focus it. */
  id?: string;
  /** Marks the trigger invalid (red edge) and names the error under it. */
  invalid?: boolean;
  describedBy?: string;
}

const CLEAR_VALUE = "__entity_picker_clear__";

export function EntityPicker({
  options,
  value,
  onChange,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  allowClear = true,
  clearLabel,
  disabled = false,
  className,
  triggerClassName,
  contentClassName,
  align = "start",
  id,
  invalid,
  describedBy,
}: EntityPickerProps) {
  const [open, setOpen] = useState(false);
  // A combobox is not named by its text: a bare FieldLabel above it names it.
  const fieldLabelId = useFieldLabelId();
  const selected = options.find((option) => option.value === value);

  return (
    <div className={cn("w-full", className)}>
      <SearchableCommandPopover
        open={open}
        onOpenChange={setOpen}
        searchPlaceholder={searchPlaceholder ?? t("Search...")}
        emptyLabel={emptyLabel ?? t("No matches")}
        align={align}
        contentClassName={cn(
          "w-[var(--radix-popover-trigger-width)] p-0",
          contentClassName,
        )}
        trigger={
          <Button
            type="button"
            variant="outline"
            role="combobox"
            id={id}
            disabled={disabled}
            aria-expanded={open}
            aria-labelledby={fieldLabelId}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className={cn(
              "w-full justify-between font-normal",
              !selected && "text-muted-foreground",
              invalid && "border-destructive hover:border-destructive",
              triggerClassName,
            )}
          >
            <span className="flex min-w-0 items-center gap-2 text-left">
              {selected?.leftAdornment ? (
                <span className="shrink-0">{selected.leftAdornment}</span>
              ) : null}
              <span className="truncate">
                {selected ? selected.label : placeholder ?? t("Select")}
              </span>
            </span>
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-60" />
          </Button>
        }
      >
        <CommandGroup>
          {allowClear && options.length > 0 ? (
            <CommandItem
              value={CLEAR_VALUE}
              onSelect={() => {
                onChange(undefined);
                setOpen(false);
              }}
            >
              <Check
                className={cn(
                  "mr-2 h-4 w-4",
                  !value ? "opacity-100" : "opacity-0",
                )}
              />
              <span className="text-muted-foreground">
                {clearLabel ?? t("None")}
              </span>
            </CommandItem>
          ) : null}
          {options.map((option) => (
            <CommandItem
              key={option.value}
              value={option.value}
              keywords={[
                option.label,
                option.description ?? "",
                ...(option.keywords ?? []),
              ].filter(Boolean)}
              disabled={option.disabled}
              onSelect={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              <Check
                className={cn(
                  "mr-2 h-4 w-4 shrink-0",
                  value === option.value ? "opacity-100" : "opacity-0",
                )}
              />
              {option.leftAdornment ? (
                <span className="mr-2 shrink-0">{option.leftAdornment}</span>
              ) : null}
              <div className="flex min-w-0 flex-col">
                <span className="truncate">{option.label}</span>
                {option.description ? (
                  <span className="truncate text-xs text-muted-foreground">
                    {option.description}
                  </span>
                ) : null}
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </SearchableCommandPopover>
    </div>
  );
}
