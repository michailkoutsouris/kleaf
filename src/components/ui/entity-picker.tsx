import * as React from "react";
import { useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandCheck,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { PickerFrame, type PickerFieldProps } from "@/components/ui/field";
import { FieldTrigger } from "@/components/ui/field-trigger";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useContainedWheelScroll } from "@/hooks/use-contained-wheel-scroll";
import { t } from "@/lib/i18n";

export interface EntityPickerOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string[];
  disabled?: boolean;
  leftAdornment?: React.ReactNode;
  /** A figure at the trailing end (a faceted filter's match count). */
  count?: number;
}

/** Case-, accent- and punctuation-blind, so "γιαννης" finds "Γιάννης" and "john@x" finds "john@x.com". */
function searchToken(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The one search every picker list runs: the typed text inside the option's value or keywords. */
export function matchPickerSearch(value: string, search: string, keywords: string[] = []) {
  const needle = searchToken(search);
  if (!needle) return 1;
  return [value, ...keywords].some((entry) => searchToken(entry).includes(needle)) ? 1 : 0;
}

// cmdk needs a value for every row; the none row's never collides with a record id.
const NONE_ROW = "\u0000none";

interface PickerListProps {
  options: EntityPickerOption[];
  isSelected: (value: string) => boolean;
  onSelect: (value: string) => void;
  /** Several values at once: each row is ticked on and off (aria-checked) and the list stays open. */
  multiple?: boolean;
  /** A search field over the list. */
  search?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  /** A first row that picks nothing, reading this. */
  noneLabel?: string;
  /** Names the list and its group: the field's label, or a faceted filter's title. */
  "aria-label"?: string;
}

/**
 * The list every picker opens: the entity picker's, the domain pickers' and
 * the faceted filters'. One option row, one search, one "none" row.
 */
export function PickerList({
  options,
  isSelected,
  onSelect,
  multiple,
  search = true,
  searchPlaceholder,
  emptyLabel,
  noneLabel,
  "aria-label": ariaLabel,
}: PickerListProps) {
  const { scrollRef, handleWheel } = useContainedWheelScroll<HTMLDivElement>();
  const rowId = React.useId();
  return (
    <Command
      className="w-full"
      filter={matchPickerSearch}
      // With no search field the list itself takes the arrow keys.
      tabIndex={search ? undefined : -1}
      data-picker-list=""
    >
      {search ? <CommandInput placeholder={searchPlaceholder ?? t("Search")} /> : null}
      <CommandList
        ref={scrollRef}
        // cmdk names the listbox "Suggestions" unless told; the list and its group take the picker's name.
        label={ariaLabel}
        className="kleaf-scrollbar-hidden overscroll-contain"
        onWheelCapture={handleWheel}
      >
        <CommandEmpty>{emptyLabel ?? t("No matches")}</CommandEmpty>
        {/* The heading is for screen readers only: it names the options' group. */}
        <CommandGroup heading={ariaLabel} className="[&_[cmdk-group-heading]]:sr-only">
          {noneLabel !== undefined ? (
            <CommandItem value={NONE_ROW} keywords={[noneLabel]} onSelect={() => onSelect("")}>
              <CommandCheck checked={isSelected("")} />
              <span className="text-muted-foreground">{noneLabel}</span>
            </CommandItem>
          ) : null}
          {options.map((option, index) => {
            const selected = isSelected(option.value);
            // The row is named by its label alone; the description and the count describe it.
            const id = `${rowId}-${index}`;
            const described = [option.description ? `${id}-description` : "", option.count ? `${id}-count` : ""]
              .filter(Boolean)
              .join(" ");
            return (
              <CommandItem
                key={option.value}
                // cmdk reads "" as "nothing highlighted", so a filter's "none" option ("" value) takes the none row's id.
                value={option.value || NONE_ROW}
                keywords={[option.label, option.description ?? "", ...(option.keywords ?? [])].filter(Boolean)}
                disabled={option.disabled}
                // cmdk owns aria-selected (the row under the keys), so a ticked row says so with aria-checked.
                aria-checked={multiple ? selected : undefined}
                aria-labelledby={`${id}-label`}
                aria-describedby={described || undefined}
                onSelect={() => onSelect(option.value)}
              >
                {multiple ? (
                  // The tick's look only: the row is the control and carries the state.
                  <Checkbox checked={selected} tabIndex={-1} aria-hidden className="pointer-events-none shrink-0" />
                ) : (
                  <CommandCheck checked={selected} />
                )}
                {option.leftAdornment ? <span className="shrink-0">{option.leftAdornment}</span> : null}
                <div className="flex min-w-0 flex-col">
                  <span id={`${id}-label`} className="truncate">{option.label}</span>
                  {option.description ? (
                    <span id={`${id}-description`} className="truncate text-xs text-muted-foreground">{option.description}</span>
                  ) : null}
                </div>
                {option.count ? (
                  <span id={`${id}-count`} className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">{option.count}</span>
                ) : null}
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/** Focuses a search-less picker list as its popover opens, so the arrow keys move through it. */
export function focusPickerList(event: Event) {
  const list = (event.target as HTMLElement).querySelector<HTMLElement>("[data-picker-list]");
  if (!list || list.querySelector("input")) return;
  event.preventDefault();
  list.focus();
}

interface EntityPickerBaseProps extends PickerFieldProps {
  options: EntityPickerOption[];
  /** Offers a "none" row (`noneLabel`, default "None") that clears the value. */
  clearable?: boolean;
  noneLabel?: string;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  align?: "start" | "center" | "end";
  /** The trigger's id, so a FieldLabel names it and a form can focus it. */
  id?: string;
  /** Names the picker where no label sits above it (a row of a list). */
  "aria-label"?: string;
  "aria-describedby"?: string;
  /** The trigger's text for the picked option, when it differs from the list's label. */
  renderValue?: (option: EntityPickerOption) => React.ReactNode;
  /** Classes for the field around the picker (with a label). */
  className?: string;
}

/** One value: what the domain pickers (country, currency, product, …) take. */
export type EntityPickerProps = EntityPickerBaseProps & {
  multiple?: false;
  /** The picked value; "" (or none given) is nothing picked. */
  value?: string;
  /** Gets the picked value, or "" when the none row is picked. */
  onChange: (value: string) => void;
};

/** Several values: each row ticks on and off, the list stays open and the trigger lists the picked. */
export type MultiEntityPickerProps = EntityPickerBaseProps & {
  multiple: true;
  value: readonly string[];
  onChange: (values: string[]) => void;
};

/**
 * THE combobox: a field trigger that opens a searchable list. Every domain
 * picker (customer, vehicle, staff, supplier, product, location, country,
 * currency) is this with its own options.
 */
export function EntityPicker(props: EntityPickerProps | MultiEntityPickerProps) {
  const {
    options,
    clearable = false,
    noneLabel,
    placeholder,
    searchPlaceholder,
    emptyLabel,
    disabled = false,
    align = "start",
    id,
    label,
    required,
    error,
    name,
    className,
    renderValue,
    "aria-label": ariaLabel,
    "aria-describedby": describedBy,
  } = props;
  const [open, setOpen] = useState(false);
  const many = props.multiple === true ? props : null;
  const one = props.multiple === true ? null : props;
  const picked: readonly string[] = many ? many.value : one?.value ? [one.value] : [];
  const selected = options.filter((option) => picked.includes(option.value));
  const shown = selected.length === 1 ? selected[0] : undefined;

  const pick = (next: string) => {
    if (many) {
      many.onChange(picked.includes(next) ? picked.filter((value) => value !== next) : [...picked, next]);
    } else {
      one?.onChange(next);
      setOpen(false);
    }
  };

  return (
    <PickerFrame label={label} required={required} error={error} name={name} id={id} disabled={disabled} className={className}>
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <FieldTrigger
            role="combobox"
            id={id}
            disabled={disabled}
            placeholder={selected.length === 0}
            aria-expanded={open}
            aria-label={ariaLabel}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
          >
            <span className="flex min-w-0 items-center gap-2">
              {shown?.leftAdornment ? <span className="shrink-0">{shown.leftAdornment}</span> : null}
              <span className="truncate">
                {selected.length === 0
                  ? (placeholder ?? t("Select"))
                  : shown && renderValue
                    ? renderValue(shown)
                    : selected.map((option) => option.label).join(", ")}
              </span>
            </span>
          </FieldTrigger>
        </PopoverTrigger>
        <PopoverContent
          align={align}
          className="w-[var(--radix-popover-trigger-width)] min-w-[16rem] max-w-[min(26rem,calc(100vw-2rem))] p-0"
        >
          <PickerList
            options={options}
            isSelected={(candidate) => picked.includes(candidate) || (candidate === "" && picked.length === 0)}
            onSelect={pick}
            multiple={props.multiple}
            searchPlaceholder={searchPlaceholder}
            emptyLabel={emptyLabel}
            noneLabel={clearable ? (noneLabel ?? t("None")) : undefined}
            // The list is named after its field, not cmdk's "Suggestions".
            aria-label={typeof label === "string" ? label : ariaLabel}
          />
        </PopoverContent>
      </Popover>
    </PickerFrame>
  );
}

/**
 * The records a dialog's quick-add just made, merged into a domain picker's
 * list until the list's refetch has them, so the new record is picked at once.
 */
export function useAddedRecords<T>(records: readonly T[] | undefined, idOf: (record: T) => string) {
  const [added, setAdded] = useState<T[]>([]);
  const idRef = React.useRef(idOf);
  idRef.current = idOf;
  const merged = React.useMemo(() => {
    const list = records ?? [];
    const known = new Set(list.map((record) => idRef.current(record)));
    return [...list, ...added.filter((record) => !known.has(idRef.current(record)))];
  }, [records, added]);
  const add = React.useCallback((record: T) => {
    setAdded((prev) => [...prev.filter((entry) => idRef.current(entry) !== idRef.current(record)), record]);
  }, []);
  return [merged, add] as const;
}


/** What a domain picker hook (useCustomerPicker, useVehiclePicker, …) hands its dialog. */
export interface DomainPicker<T> {
  /** Spread into an EntityPicker: options, value, onChange and the entity's wording. */
  picker: Pick<EntityPickerBaseProps, "options" | "placeholder" | "searchPlaceholder" | "emptyLabel"> & {
    value?: string;
    onChange: (value: string) => void;
  };
  /** The records listed, the quick-added ones included. */
  records: T[];
  /** The sidecar's "New …" action: the new record joins the list and is picked. */
  quickAdd: SidecarAction;
}
