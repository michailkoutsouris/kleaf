"use client";

import * as React from "react";
import { GlobeIcon } from "@/components/ui/phosphor-icons";
import { CircleFlag } from "react-circle-flags";

import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  getPhoneCallingCode,
  getPhoneCountryData,
  normalizePhoneDraftValue,
  resolveDefaultPhoneCountryAlpha2,
  resolvePhoneInput,
  type PhoneCountryData,
} from "@/shared/phone";

interface PhoneInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  onCountryChange?: (data: PhoneCountryData | undefined) => void;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  placeholder?: string;
  defaultCountry?: string;
  className?: string;
  inline?: boolean;
}

function buildSyntheticChangeEvent(
  event: React.ChangeEvent<HTMLInputElement>,
  value: string,
) {
  return {
    ...event,
    target: {
      ...event.target,
      value,
    },
    currentTarget: {
      ...event.currentTarget,
      value,
    },
  } as React.ChangeEvent<HTMLInputElement>;
}

export const PhoneInput = React.forwardRef<HTMLInputElement, PhoneInputProps>(
  (
    {
      className,
      onCountryChange,
      onChange,
      value,
      placeholder,
      defaultCountry,
      inline = false,
      autoComplete = "tel",
      name = "phone",
      type = "tel",
      ...props
    },
    ref,
  ) => {
    const defaultCountryAlpha2 = React.useMemo(
      () =>
        resolveDefaultPhoneCountryAlpha2({
          defaultCountryAlpha2: defaultCountry,
          country: defaultCountry,
          rawInput: value,
        }),
      [defaultCountry, value],
    );
    const initializedRef = React.useRef(false);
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
    const countryData = React.useMemo(
      () => getPhoneCountryData(countryAlpha2),
      [countryAlpha2],
    );

    React.useEffect(() => {
      onCountryChange?.(countryData);
    }, [countryData, onCountryChange]);

    React.useEffect(() => {
      if (initializedRef.current) {
        return;
      }

      if (normalizePhoneDraftValue(value)) {
        initializedRef.current = true;
        return;
      }

      const callingCode = getPhoneCallingCode(defaultCountryAlpha2);
      if (!callingCode || !onChange) {
        initializedRef.current = true;
        return;
      }

      initializedRef.current = true;
      const syntheticEvent = {
        target: { value: callingCode },
        currentTarget: { value: callingCode },
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }, [defaultCountryAlpha2, onChange, value]);

    const handlePhoneChange = React.useCallback(
      (event: React.ChangeEvent<HTMLInputElement>) => {
        const nextDraft = normalizePhoneDraftValue(event.target.value);
        const nextResolved = resolvePhoneInput(nextDraft, {
          defaultCountryAlpha2,
        });

        if (nextResolved.status === "resolved") {
          onChange?.(buildSyntheticChangeEvent(event, nextResolved.e164));
          return;
        }

        onChange?.(buildSyntheticChangeEvent(event, nextResolved.normalizedInput));
      },
      [defaultCountryAlpha2, onChange],
    );

    const containerClasses = cn(
      "korvin-field-control flex h-[var(--control-h)] w-full items-center gap-2 rounded-md border border-input bg-input px-[var(--control-px)] py-2 text-sm text-foreground transition-[border-color,box-shadow,color] duration-fast ease-korvin hover:border-border-strong/70 focus-within:border-ring focus-within:outline-none",
      inline && "rounded-l-none",
      className,
    );

    return (
      <div className={containerClasses}>
        {!inline ? (
          <div className="inline-flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full">
            {countryAlpha2 ? (
              <CircleFlag countryCode={countryAlpha2.toLowerCase()} height={20} />
            ) : (
              <GlobeIcon className="h-4 w-4 text-muted-foreground" />
            )}
          </div>
        ) : null}
        <input
          ref={ref}
          value={value}
          onChange={handlePhoneChange}
          placeholder={placeholder || t("Enter number")}
          type={type}
          autoComplete={autoComplete}
          name={name}
          className={cn(
            "flex h-full w-full border-none bg-transparent p-0 text-sm text-foreground outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
          )}
          {...props}
        />
      </div>
    );
  },
);

PhoneInput.displayName = "PhoneInput";
