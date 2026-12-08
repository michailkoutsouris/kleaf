"use client";

import * as React from "react";
import { CaretDownIcon, CoinsIcon } from "@/components/ui/phosphor-icons";
import { useLocation } from "react-router-dom";

import { CommandCheck, CommandGroup, CommandItem } from "@/components/ui/command";
import { FIELD_TRIGGER_CLASS, FIELD_TRIGGER_ICON_CLASS } from "@/components/ui/field-trigger";
import { useFieldLabelId } from "@/components/ui/field";
import { SearchableCommandPopover } from "@/components/ui/searchable-command-popover";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  getAllCurrencies,
  getCurrencyDisplayLabel,
  getCurrencyInputSuffix,
  getCurrencySearchAliases,
  normalizeCurrencyCode,
  type CurrencyData,
} from "@/shared/currency";

interface CurrencySelectProps extends Omit<
  React.ComponentPropsWithoutRef<"button">,
  "defaultValue" | "value" | "onChange"
> {
  currencies?: CurrencyData[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onCurrencySelect?: (currency: CurrencyData) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  small?: boolean;
}

type CurrencyOption = CurrencyData & {
  displayLabel: string;
  searchAliases: string[];
};

function normalizeSearchToken(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function filterCurrencyOption(
  value: string,
  search: string,
  keywords: string[] = [],
) {
  const normalizedSearch = normalizeSearchToken(search);

  if (!normalizedSearch) {
    return 1;
  }

  const haystacks = [value, ...keywords].map(normalizeSearchToken);

  return haystacks.some((entry) => entry.includes(normalizedSearch)) ? 1 : 0;
}

export const CurrencySelect = React.forwardRef<
  HTMLButtonElement,
  CurrencySelectProps
>(
  (
    {
      currencies = getAllCurrencies(),
      value,
      defaultValue,
      onValueChange,
      onCurrencySelect,
      placeholder,
      searchPlaceholder,
      emptyLabel,
      disabled = false,
      small = false,
      className,
      type = "button",
      ...props
    },
    ref,
  ) => {
    const location = useLocation();
    const [open, setOpen] = React.useState(false);
    const fieldLabelId = useFieldLabelId();
    const localizedOptions = React.useMemo<CurrencyOption[]>(
      () =>
        currencies.map((currency) => ({
          ...currency,
          displayLabel: getCurrencyDisplayLabel(currency.code),
          searchAliases: getCurrencySearchAliases(currency.code),
        })),
      [currencies],
    );

    const normalizedCurrentValue = React.useMemo(
      () => normalizeCurrencyCode(value || defaultValue),
      [defaultValue, value],
    );

    const selectedCurrency = React.useMemo(
      () =>
        localizedOptions.find(
          (currency) => currency.code === normalizedCurrentValue,
        ),
      [localizedOptions, normalizedCurrentValue],
    );

    const handleSelect = React.useCallback(
      (currency: CurrencyData) => {
        onValueChange?.(currency.code);
        onCurrencySelect?.(currency);
        setOpen(false);
      },
      [onCurrencySelect, onValueChange],
    );

    const closeOnChangeKey = React.useMemo(
      () =>
        [location.key, location.pathname, location.search, location.hash].join(
          "|",
        ),
      [location.hash, location.key, location.pathname, location.search],
    );

    return (
      <SearchableCommandPopover
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button
            ref={ref}
            type={type}
            disabled={disabled}
            role="combobox"
            aria-expanded={open}
            aria-labelledby={props["aria-label"] ? undefined : fieldLabelId}
            className={cn(
              FIELD_TRIGGER_CLASS,
              small && "h-8 px-3 text-xs",
              className,
            )}
            {...props}
          >
            {selectedCurrency ? (
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                <span className="inline-flex min-w-6 shrink-0 items-center justify-center rounded bg-secondary px-1.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                  {getCurrencyInputSuffix(selectedCurrency.code)}
                </span>
                <span className="truncate">
                  {small
                    ? selectedCurrency.code
                    : selectedCurrency.displayLabel}
                </span>
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                <CoinsIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate text-subtle">
                  {placeholder || t("Select a currency")}
                </span>
              </div>
            )}
            <CaretDownIcon className={FIELD_TRIGGER_ICON_CLASS} />
          </button>
        }
        filter={filterCurrencyOption}
        searchPlaceholder={searchPlaceholder || t("Search currency")}
        emptyLabel={emptyLabel || t("No currency found")}
        contentClassName="max-w-[min(26rem,calc(100vw-2rem))] min-w-[var(--radix-popover-trigger-width)] w-[var(--radix-popover-trigger-width)] p-0"
        listClassName="max-h-[280px]"
        closeOnChangeKey={closeOnChangeKey}
      >
        <CommandGroup>
          {localizedOptions.map((currency) => (
            <CommandItem
              key={currency.code}
              value={currency.displayLabel}
              keywords={currency.searchAliases}
              onSelect={() => handleSelect(currency)}
            >
              <CommandCheck checked={currency.code === selectedCurrency?.code} />
              <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                <span className="shrink-0 font-medium text-foreground/80">
                  {currency.code}
                </span>
                <span className="truncate">{currency.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {getCurrencyInputSuffix(currency.code)}
                </span>
              </div>
            </CommandItem>
          ))}
        </CommandGroup>
      </SearchableCommandPopover>
    );
  },
);

CurrencySelect.displayName = "CurrencySelect";
