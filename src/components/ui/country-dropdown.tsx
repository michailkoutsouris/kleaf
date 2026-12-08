"use client";

import * as React from "react";
import { countries } from "country-data-list";
import { CaretDownIcon, GlobeIcon } from "@/components/ui/phosphor-icons";
import { CountryFlag } from "@/components/ui/country-flag";

import { CommandCheck, CommandGroup, CommandItem } from "@/components/ui/command";
import { FIELD_TRIGGER_CLASS, FIELD_TRIGGER_ICON_CLASS } from "@/components/ui/field-trigger";
import { SearchableCommandPopover } from "@/components/ui/searchable-command-popover";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  formatCountryDisplayName,
  getCountrySearchAliases,
  normalizeCountrySearchToken,
  normalizeCountryToAlpha3,
} from "@/shared/country";

type Country = {
  alpha2: string;
  alpha3: string;
  countryCallingCodes: string[];
  currencies: string[];
  emoji?: string;
  ioc: string;
  languages: string[];
  name: string;
  status: string;
};

type CountryOption = Country & {
  displayLabel: string;
  searchAliases: string[];
};

interface CountryDropdownProps extends Omit<
  React.ComponentPropsWithoutRef<"button">,
  "defaultValue" | "onChange"
> {
  options?: Country[];
  onChange?: (country: Country | null) => void;
  defaultValue?: string;
  disabled?: boolean;
  placeholder?: string;
  slim?: boolean;
  allowClear?: boolean;
  searchPlaceholder?: string;
  emptyLabel?: string;
  clearLabel?: string;
}

const DEFAULT_OPTIONS = Array.from(
  new Map(
    countries.all
      .filter(
        (country: Country) =>
          Boolean(country.alpha2) &&
          Boolean(country.alpha3) &&
          Boolean(country.name) &&
          Boolean(country.emoji) &&
          country.status !== "deleted" &&
          country.ioc !== "PRK",
      )
      .map((country: Country) => [country.alpha3, country] as const),
  ).values(),
);

function filterCountryOption(
  value: string,
  search: string,
  keywords: string[] = [],
) {
  const normalizedSearch = normalizeCountrySearchToken(search);

  if (!normalizedSearch) {
    return 1;
  }

  const haystacks = [value, ...keywords].map((entry) =>
    normalizeCountrySearchToken(entry),
  );

  return haystacks.some((entry) => entry.includes(normalizedSearch)) ? 1 : 0;
}

const CountryDropdownComponent = (
  {
    options = DEFAULT_OPTIONS,
    onChange,
    defaultValue,
    disabled = false,
    placeholder,
    slim = false,
    allowClear = false,
    searchPlaceholder,
    emptyLabel,
    clearLabel,
    className,
    type = "button",
    ...props
  }: CountryDropdownProps,
  ref: React.ForwardedRef<HTMLButtonElement>,
) => {
  const language = getLanguage(); // memo key: names follow the interface language
  const [open, setOpen] = React.useState(false);
  const [selectedCountry, setSelectedCountry] = React.useState<
    Country | undefined
  >();

  const localizedOptions = React.useMemo<CountryOption[]>(
    () =>
      options.map((option) => ({
        ...option,
        displayLabel:
          formatCountryDisplayName(option.alpha3) || option.name,
        searchAliases: getCountrySearchAliases(option.alpha2),
      })),
    [language, options],
  );

  const normalizedDefaultValue = React.useMemo(
    () => normalizeCountryToAlpha3(defaultValue),
    [defaultValue],
  );

  React.useEffect(() => {
    if (!normalizedDefaultValue) {
      setSelectedCountry(undefined);
      return;
    }

    const initialCountry = localizedOptions.find(
      (country) => country.alpha3 === normalizedDefaultValue,
    );

    setSelectedCountry(initialCountry);
  }, [localizedOptions, normalizedDefaultValue]);

  const handleSelect = React.useCallback(
    (country: Country | null) => {
      setSelectedCountry(country || undefined);
      onChange?.(country);
      setOpen(false);
    },
    [onChange],
  );

  const resolvedPlaceholder = placeholder || t("Select a country");
  const resolvedSearchPlaceholder = searchPlaceholder || t("Search country");
  const resolvedEmptyLabel = emptyLabel || t("No country found");
  const resolvedClearLabel = clearLabel || t("Clear country");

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
          className={cn(
            FIELD_TRIGGER_CLASS,
            slim && "h-8 w-20 px-3 text-xs",
            className,
          )}
          {...props}
        >
          {selectedCountry ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <CountryFlag code={selectedCountry.alpha2} />
              {!slim ? (
                <span className="truncate">
                  {formatCountryDisplayName(selectedCountry.alpha3) ||
                    selectedCountry.name}
                </span>
              ) : null}
            </div>
          ) : slim ? (
            <GlobeIcon className="h-4 w-4 text-muted-foreground" />
          ) : (
            <span className="truncate text-subtle">
              {resolvedPlaceholder}
            </span>
          )}
          <CaretDownIcon className={FIELD_TRIGGER_ICON_CLASS} />
        </button>
      }
      filter={filterCountryOption}
      searchPlaceholder={resolvedSearchPlaceholder}
      emptyLabel={resolvedEmptyLabel}
      contentClassName="max-w-[min(24rem,calc(100vw-2rem))] min-w-[var(--radix-popover-trigger-width)] w-[var(--radix-popover-trigger-width)] p-0"
      listClassName="max-h-[270px]"
    >
      <CommandGroup>
        {allowClear ? (
          <CommandItem
            value="__clear_country__"
            keywords={["clear", "reset", "none", "empty"]}
            onSelect={() => handleSelect(null)}
          >
            <CommandCheck checked={!selectedCountry} />
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <GlobeIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{resolvedClearLabel}</span>
            </div>
          </CommandItem>
        ) : null}

        {localizedOptions.map((option) => (
          <CommandItem
            key={option.alpha3}
            value={`${option.displayLabel} ${option.alpha3} ${option.alpha2}`}
            keywords={option.searchAliases}
            onSelect={() => handleSelect(option)}
          >
            <CommandCheck checked={option.alpha3 === selectedCountry?.alpha3} />
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <CountryFlag code={option.alpha2} />
              <span className="truncate">{option.displayLabel}</span>
            </div>
          </CommandItem>
        ))}
      </CommandGroup>
    </SearchableCommandPopover>
  );
};

CountryDropdownComponent.displayName = "CountryDropdown";

export const CountryDropdown = React.forwardRef(CountryDropdownComponent);
