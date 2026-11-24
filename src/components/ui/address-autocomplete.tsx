"use client";

import * as React from "react";
import {
  Loader2,
  MapPin,
  Save,
  Search,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { CountryDropdown } from "@/components/ui/country-dropdown";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  clearAddressValue,
  formatAddressDisplay,
  hasAddressSelection,
  normalizeAddressValue,
  type AddressAutocompleteValue,
} from "@/shared/address";
import { formatCountryDisplayName, type CountryLanguage } from "@/shared/country";

interface AddressAutocompleteProps
  extends Omit<
    React.ComponentPropsWithoutRef<"input">,
    "defaultValue" | "onChange" | "value"
  > {
  address: AddressAutocompleteValue;
  setAddress: (address: AddressAutocompleteValue) => void;
  searchInput: string;
  setSearchInput: (searchInput: string) => void;
  dialogTitle: string;
  showInlineError?: boolean;
  placeholder?: string;
  preserveCountryOnClear?: boolean;
  showCountryField?: boolean;
  countryRequired?: boolean;
}

type AddressPrediction = {
  placePrediction?: {
    placeId?: string;
    place?: string;
    text?: {
      text?: string;
    };
    structuredFormat?: {
      mainText?: { text?: string };
      secondaryText?: { text?: string };
    };
  };
};

function useDebouncedValue<T>(value: T, delay = 350) {
  const [debouncedValue, setDebouncedValue] = React.useState(value);

  React.useEffect(() => {
    const timeoutId = window.setTimeout(() => setDebouncedValue(value), delay);
    return () => window.clearTimeout(timeoutId);
  }, [delay, value]);

  return debouncedValue;
}

function resolveAddressLanguage(): CountryLanguage {
  return getLanguage() === "el" ? "el" : "en";
}

function getPredictionLabel(prediction: AddressPrediction) {
  return (
    prediction.placePrediction?.text?.text ||
    prediction.placePrediction?.structuredFormat?.mainText?.text ||
    ""
  );
}

function getPredictionSecondaryLabel(prediction: AddressPrediction) {
  return prediction.placePrediction?.structuredFormat?.secondaryText?.text || "";
}

function getPredictionPlaceToken(prediction: AddressPrediction) {
  return (
    prediction.placePrediction?.place ||
    prediction.placePrediction?.placeId ||
    ""
  );
}

export function AddressAutocomplete({
  address,
  setAddress,
  searchInput,
  setSearchInput,
  dialogTitle,
  showInlineError = true,
  placeholder,
  preserveCountryOnClear = false,
  showCountryField = true,
  countryRequired = false,
  className,
  disabled = false,
  id,
  name,
  autoComplete = "street-address",
  ...props
}: AddressAutocompleteProps) {
  const language = resolveAddressLanguage();
  const normalizedAddress = normalizeAddressValue(address, language);
  const selectedAddressLabel = formatAddressDisplay(normalizedAddress, language);
  const hasSelectedAddress = hasAddressSelection(normalizedAddress);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = React.useState(false);
  const [hasBlurredSearch, setHasBlurredSearch] = React.useState(false);
  const [isEditingSearch, setIsEditingSearch] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<AddressPrediction[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = React.useState(false);
  const [selectionLoading, setSelectionLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState("");
  const debouncedSearchInput = useDebouncedValue(searchInput);

  const inputValue =
    isEditingSearch || !hasSelectedAddress
      ? searchInput
      : selectedAddressLabel;

  const shouldShowPopover =
    suggestionsOpen &&
    Boolean(searchInput.trim() || suggestionsLoading || suggestions.length);

  React.useEffect(() => {
    if (!debouncedSearchInput.trim() || disabled) {
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }

    const abortController = new AbortController();

    async function fetchSuggestions() {
      setSuggestionsLoading(true);
      setErrorMessage("");
      setSuggestionsOpen(true);

      try {
        const query = new URLSearchParams({
          input: debouncedSearchInput.trim(),
          language,
          country:
            normalizedAddress.countryAlpha3 || normalizedAddress.country || "",
        });
        const response = await fetch(`/api/address/autocomplete?${query}`, {
          signal: abortController.signal,
        });
        const payload = (await response.json().catch(() => null)) as
          | { data?: AddressPrediction[] | null; error?: string | null }
          | null;

        if (!response.ok || payload?.error) {
          throw new Error(
            payload?.error || t("Address autocomplete is unavailable right now"),
          );
        }

        setSuggestions(Array.isArray(payload?.data) ? payload.data : []);
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
          return;
        }

        setSuggestions([]);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : t("Address autocomplete is unavailable right now"),
        );
      } finally {
        setSuggestionsLoading(false);
      }
    }

    void fetchSuggestions();

    return () => abortController.abort();
  }, [
    debouncedSearchInput,
    disabled,
    language,
    normalizedAddress.country,
    normalizedAddress.countryAlpha3,
  ]);

  const handleSelectPrediction = async (prediction: AddressPrediction) => {
    const placeToken = getPredictionPlaceToken(prediction);

    if (!placeToken) {
      return;
    }

    setSelectionLoading(true);
    setErrorMessage("");

    try {
      const query = new URLSearchParams({
        placeId: placeToken,
        language,
      });
      const response = await fetch(`/api/address/place?${query}`);
      const payload = (await response.json().catch(() => null)) as
        | {
            data?: {
              address?: AddressAutocompleteValue | null;
            } | null;
            error?: string | null;
          }
        | null;

      if (!response.ok || payload?.error || !payload?.data?.address) {
        throw new Error(
          payload?.error || t("Couldn't load the selected address"),
        );
      }

      setAddress(normalizeAddressValue(payload.data.address, language));
      setSearchInput("");
      setIsEditingSearch(false);
      setSuggestions([]);
      setHasBlurredSearch(false);
      setSuggestionsOpen(false);
      setDialogOpen(true);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("Couldn't load the selected address"),
      );
    } finally {
      setSelectionLoading(false);
    }
  };

  const handleClear = () => {
    setAddress(
      clearAddressValue(normalizedAddress, {
        preserveCountry: preserveCountryOnClear,
        language,
      }),
    );
    setSearchInput("");
    setIsEditingSearch(false);
    setSuggestions([]);
    setErrorMessage("");
    setHasBlurredSearch(false);
    setSuggestionsOpen(false);
  };

  const showSearchError =
    showInlineError &&
    hasBlurredSearch &&
    Boolean(searchInput.trim());

  const openManualDialogFromInput = (
    event: React.PointerEvent<HTMLInputElement>,
  ) => {
    if (
      disabled ||
      selectionLoading ||
      !hasSelectedAddress ||
      isEditingSearch ||
      Boolean(searchInput.trim())
    ) {
      return;
    }

    event.preventDefault();
    setSuggestionsOpen(false);
    setDialogOpen(true);
  };

  return (
    <div className={cn("space-y-2", className)}>
      <Popover open={shouldShowPopover} onOpenChange={setSuggestionsOpen}>
        <div className="flex items-start gap-2">
          <PopoverAnchor asChild>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={id}
                name={name}
                value={inputValue}
                disabled={disabled || selectionLoading}
                placeholder={placeholder || t("Enter street address")}
                autoComplete={autoComplete}
                className={cn(
                  "pl-9 pr-9",
                  hasSelectedAddress &&
                    !isEditingSearch &&
                    !searchInput.trim() &&
                    "cursor-pointer",
                )}
                onPointerDown={openManualDialogFromInput}
                onChange={(event) => {
                  setIsEditingSearch(true);
                  setSearchInput(event.target.value);
                  setHasBlurredSearch(false);
                  setErrorMessage("");
                  if (!event.target.value.trim()) {
                    setSuggestions([]);
                  }
                }}
                onFocus={(event) => {
                  if (!isEditingSearch && hasSelectedAddress && !searchInput.trim()) {
                    const inputElement = event.currentTarget;
                    window.requestAnimationFrame(() => {
                      inputElement.select();
                    });
                  }
                  if (searchInput.trim() || suggestions.length > 0) {
                    setSuggestionsOpen(true);
                  }
                }}
                onBlur={() => {
                  window.setTimeout(() => setSuggestionsOpen(false), 120);
                  if (!searchInput.trim() && hasSelectedAddress) {
                    setIsEditingSearch(false);
                  }
                  setHasBlurredSearch(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    setSuggestionsOpen(false);
                    if (hasSelectedAddress && !searchInput.trim()) {
                      setIsEditingSearch(false);
                    }
                    return;
                  }

                  if (event.key === "Enter" && searchInput.trim()) {
                    event.preventDefault();
                  }
                }}
                {...props}
              />
              {suggestionsLoading || selectionLoading ? (
                <Loader2 className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />
              ) : null}
            </div>
          </PopoverAnchor>

          {hasSelectedAddress ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={disabled || selectionLoading}
              aria-label={t("Clear address")}
              onClick={handleClear}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              disabled={disabled || selectionLoading}
              onClick={() => setDialogOpen(true)}
            >
              {t("Enter manually")}
            </Button>
          )}
        </div>

        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-[var(--radix-popover-trigger-width)] max-h-72 overflow-hidden p-0"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <Command shouldFilter={false} className="rounded-lg border-0 shadow-none">
            <CommandList className="max-h-72">
              {suggestionsLoading ? (
                <div className="flex h-28 items-center justify-center">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              ) : null}
              {!suggestionsLoading ? (
                <CommandGroup>
                  {suggestions.map((prediction) => {
                    const label = getPredictionLabel(prediction);
                    const secondaryLabel =
                      getPredictionSecondaryLabel(prediction);
                    const placeToken = getPredictionPlaceToken(prediction);

                    if (!label || !placeToken) {
                      return null;
                    }

                    return (
                      <CommandItem
                        key={placeToken}
                        value={label}
                        onSelect={() => {
                          void handleSelectPrediction(prediction);
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        className="items-start gap-3 px-3 py-2.5"
                      >
                        <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {label}
                          </p>
                          {secondaryLabel ? (
                            <p className="truncate text-xs text-muted-foreground">
                              {secondaryLabel}
                            </p>
                          ) : null}
                        </div>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              ) : null}
              {!suggestionsLoading ? (
                <CommandEmpty>
                  {searchInput.trim()
                    ? t("No address found")
                    : t("Start typing an address")}
                </CommandEmpty>
              ) : null}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {errorMessage ? (
        <p className="text-sm text-destructive">{errorMessage}</p>
      ) : null}
      {showSearchError ? (
        <p className="text-sm text-destructive">
          {t("Select a valid address from the list")}
        </p>
      ) : null}

      <AddressAutocompleteDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        address={normalizedAddress}
        setAddress={setAddress}
        title={dialogTitle}
        language={language}
        showCountryField={showCountryField}
        countryRequired={countryRequired}
      />
    </div>
  );
}

interface AddressAutocompleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  address: AddressAutocompleteValue;
  setAddress: (address: AddressAutocompleteValue) => void;
  title: string;
  language: CountryLanguage;
  showCountryField: boolean;
  countryRequired: boolean;
}

function AddressAutocompleteDialog({
  open,
  onOpenChange,
  address,
  setAddress,
  title,
  language,
  showCountryField,
  countryRequired,
}: AddressAutocompleteDialogProps) {
  const [address1, setAddress1] = React.useState("");
  const [address2, setAddress2] = React.useState("");
  const [city, setCity] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [postalCode, setPostalCode] = React.useState("");
  const [countryAlpha3, setCountryAlpha3] = React.useState("");

  React.useEffect(() => {
    if (!open) {
      return;
    }

    const normalized = normalizeAddressValue(address, language);

    setAddress1(normalized.address1);
    setAddress2(normalized.address2);
    setCity(normalized.city);
    setRegion(normalized.region);
    setPostalCode(normalized.postalCode);
    setCountryAlpha3(normalized.countryAlpha3 || "");
  }, [address, language, open]);

  const handleSave = () => {
    setAddress(
      normalizeAddressValue(
        {
          ...address,
          address1,
          address2,
          city,
          region,
          postalCode,
          country: showCountryField
            ? formatCountryDisplayName(countryAlpha3, language) || ""
            : address.country,
          countryAlpha3: showCountryField ? countryAlpha3 : address.countryAlpha3,
        },
        language,
      ),
    );
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("Edit the selected address manually")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Field>
            <FieldLabel htmlFor="address-line-1">
              {t("Address")}
            </FieldLabel>
            <Input
              id="address-line-1"
              value={address1}
              onChange={(event) => setAddress1(event.target.value)}
              placeholder={t("Enter street address")}
              autoComplete="address-line1"
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="address-line-2">
              {t("Address line 2")}
            </FieldLabel>
            <Input
              id="address-line-2"
              value={address2}
              onChange={(event) => setAddress2(event.target.value)}
              placeholder={t("Apartment, suite, unit, building")}
              autoComplete="address-line2"
            />
          </Field>

          <div className="grid gap-4 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="address-city">{t("City")}</FieldLabel>
              <Input
                id="address-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                placeholder={t("Enter city")}
                autoComplete="address-level2"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="address-region">{t("Region")}</FieldLabel>
              <Input
                id="address-region"
                value={region}
                onChange={(event) => setRegion(event.target.value)}
                placeholder={t("Enter region")}
                autoComplete="address-level1"
              />
            </Field>
          </div>

          <div
            className={cn(
              "grid gap-4",
              showCountryField ? "md:grid-cols-2" : "md:grid-cols-1",
            )}
          >
            <Field>
              <FieldLabel htmlFor="address-postal-code">
                {t("Postal Code")}
              </FieldLabel>
              <Input
                id="address-postal-code"
                value={postalCode}
                onChange={(event) => setPostalCode(event.target.value)}
                placeholder={t("Enter postal code")}
                autoComplete="postal-code"
              />
            </Field>

            {showCountryField ? (
              <Field>
                <FieldLabel htmlFor="address-country">
                  {t("Country")}
                </FieldLabel>
                <CountryDropdown
                  id="address-country"
                  defaultValue={countryAlpha3}
                  allowClear={!countryRequired}
                  placeholder={t("Select a country")}
                  onChange={(country) => setCountryAlpha3(country?.alpha3 || "")}
                />
              </Field>
            ) : null}
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
            {t("Cancel")}
          </Button>
          <Button type="button" onClick={handleSave}>
            <Save className="h-4 w-4" />
            {t("Save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
