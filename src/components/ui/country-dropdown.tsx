"use client";

import * as React from "react";
import { countries } from "country-data-list";
import { CheckIcon, ChevronDown, Globe } from "@/components/ui/phosphor-icons";
import { CircleFlag } from "react-circle-flags";

import { CommandGroup, CommandItem } from "@/components/ui/command";
import { SearchableCommandPopover } from "@/components/ui/searchable-command-popover";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  formatCountryDisplayName,
  getCountrySearchAliases,
  normalizeCountrySearchToken,
  normalizeCountryToAlpha3,
  type CountryLanguage,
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

function getResolvedLanguage(): CountryLanguage {
  return getLanguage() === "el" ? "el" : "en";
}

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
  const language = getResolvedLanguage();
  const [open, setOpen] = React.useState(false);
  const [selectedCountry, setSelectedCountry] = React.useState<
    Country | undefined
  >();

  const localizedOptions = React.useMemo<CountryOption[]>(
    () =>
      options.map((option) => ({
        ...option,
        displayLabel:
          formatCountryDisplayName(option.alpha3, language) || option.name,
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
            "korvin-field-control flex h-[var(--control-h)] w-full items-center justify-between rounded-md border border-input bg-input px-[var(--control-px)] py-2 text-sm text-foreground transition-[border-color,box-shadow,color] duration-fast ease-korvin hover:border-border-strong/70 focus-visible:border-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
            slim && "h-8 w-20 px-3 text-xs",
            className,
          )}
          {...props}
        >
          {selectedCountry ? (
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <div className="inline-flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full">
                <CircleFlag
                  countryCode={selectedCountry.alpha2.toLowerCase()}
                  height={20}
                />
              </div>
              {!slim ? (
                <span className="truncate">
                  {formatCountryDisplayName(selectedCountry.alpha3, language) ||
                    selectedCountry.name}
                </span>
              ) : null}
            </div>
          ) : slim ? (
            <Globe className="h-4 w-4 text-muted-foreground" />
          ) : (
            <span className="truncate text-muted-foreground">
              {resolvedPlaceholder}
            </span>
          )}
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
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
            className="relative flex w-full cursor-default select-none items-center rounded-sm py-2 pl-3 pr-8 text-sm outline-none data-[selected=true]:bg-secondary/90 data-[selected=true]:text-foreground"
            onSelect={() => handleSelect(null)}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <Globe className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="truncate">{resolvedClearLabel}</span>
            </div>
            <CheckIcon
              className={cn(
                "absolute right-2 h-4 w-4 shrink-0",
                selectedCountry ? "opacity-0" : "opacity-100",
              )}
            />
          </CommandItem>
        ) : null}

        {localizedOptions.map((option) => (
          <CommandItem
            key={option.alpha3}
            value={`${option.displayLabel} ${option.alpha3} ${option.alpha2}`}
            keywords={option.searchAliases}
            className="relative flex w-full cursor-default select-none items-center rounded-sm py-2 pl-3 pr-8 text-sm outline-none data-[selected=true]:bg-secondary/90 data-[selected=true]:text-foreground"
            onSelect={() => handleSelect(option)}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
              <div className="inline-flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full">
                <CircleFlag
                  countryCode={option.alpha2.toLowerCase()}
                  height={20}
                />
              </div>
              <span className="truncate">{option.displayLabel}</span>
            </div>
            <CheckIcon
              className={cn(
                "absolute right-2 h-4 w-4 shrink-0",
                option.alpha3 === selectedCountry?.alpha3
                  ? "opacity-100"
                  : "opacity-0",
              )}
            />
          </CommandItem>
        ))}
      </CommandGroup>
    </SearchableCommandPopover>
  );
};

CountryDropdownComponent.displayName = "CountryDropdown";

export const CountryDropdown = React.forwardRef(CountryDropdownComponent);
