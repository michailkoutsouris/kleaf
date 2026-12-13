import * as React from "react";
import { GlobeIcon } from "@/components/ui/phosphor-icons";
import { CountryFlag } from "@/components/ui/country-flag";

import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  normalizePhoneDraftValue,
  resolveDefaultPhoneCountryAlpha2,
  resolvePhoneInput,
} from "@/shared/phone";

interface PhoneInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  value?: string;
  /** The number as typed, made E.164 once it resolves; never called on mount. */
  onChange?: (value: string) => void;
  placeholder?: string;
  /** The record's country, in any form (alpha-2, alpha-3, a name): a number with no + reads as its. Without it, the number's own prefix, else the business country. */
  country?: string;
  className?: string;
}

export const PhoneInput = React.forwardRef<HTMLInputElement, PhoneInputProps>(
  (
    {
      className,
      onChange,
      value,
      placeholder,
      country,
      autoComplete = "tel",
      name = "phone",
      type = "tel",
      ...props
    },
    ref,
  ) => {
    const business = useBusiness();
    const defaultCountryAlpha2 = React.useMemo(
      () =>
        resolveDefaultPhoneCountryAlpha2({
          defaultCountryAlpha2: country,
          country,
          rawInput: value,
          businessCountry: business.countryAlpha2,
        }),
      [country, value, business.countryAlpha2],
    );
    const resolved = React.useMemo(
      () =>
        resolvePhoneInput(value, {
          defaultCountryAlpha2,
        }),
      [defaultCountryAlpha2, value],
    );
    const countryAlpha2 =
      (resolved.status === "resolved" || resolved.status === "empty" || resolved.status === "unresolved"
        ? resolved.alpha2
        : undefined) || defaultCountryAlpha2;

    const handlePhoneChange = React.useCallback(
      (event: React.ChangeEvent<HTMLInputElement>) => {
        const nextDraft = normalizePhoneDraftValue(event.target.value);
        const nextResolved = resolvePhoneInput(nextDraft, {
          defaultCountryAlpha2,
        });

        onChange?.(nextResolved.status === "resolved" ? nextResolved.e164 : nextResolved.normalizedInput);
      },
      [defaultCountryAlpha2, onChange],
    );

    const containerClasses = cn(
      "kleaf-field-control flex h-[var(--control-h)] w-full items-center gap-2 px-[var(--control-px)] py-2 focus-within:border-ring focus-within:outline-none",
      className,
    );

    return (
      <div className={containerClasses}>
        <div className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center">
          {countryAlpha2 ? (
            <CountryFlag code={countryAlpha2} />
          ) : (
            <GlobeIcon className="size-4 text-muted-foreground" />
          )}
        </div>
        <input
          ref={ref}
          value={value}
          onChange={handlePhoneChange}
          placeholder={placeholder || t("Enter number")}
          type={type}
          autoComplete={autoComplete}
          name={name}
          className={cn(
            "flex h-full w-full border-none bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-subtle disabled:cursor-not-allowed disabled:opacity-50",
          )}
          {...props}
        />
      </div>
    );
  },
);

PhoneInput.displayName = "PhoneInput";
