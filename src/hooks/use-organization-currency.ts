import * as React from "react";

import {
  DEFAULT_SETTINGS,
  SETTINGS_UPDATED_EVENT,
  getCachedSettings,
  getSettings,
} from "@/lib/storage";
import {
  DEFAULT_CURRENCY_CODE,
  formatMoney,
  getCurrencyInputSuffix,
  normalizeCurrencyCode,
} from "@/shared/currency";

let settingsRequest: Promise<Awaited<ReturnType<typeof getSettings>>> | null = null;

function loadOrganizationSettings() {
  if (!settingsRequest) {
    settingsRequest = getSettings().finally(() => {
      settingsRequest = null;
    });
  }

  return settingsRequest;
}

export function useOrganizationCurrency() {
  const [currencyCode, setCurrencyCode] = React.useState(() => {
    return normalizeCurrencyCode(getCachedSettings().currency) || DEFAULT_CURRENCY_CODE;
  });

  React.useEffect(() => {
    let cancelled = false;

    loadOrganizationSettings()
      .then((settings) => {
        if (!cancelled) {
          setCurrencyCode(
            normalizeCurrencyCode(settings.currency) || DEFAULT_CURRENCY_CODE,
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCurrencyCode(
            normalizeCurrencyCode(getCachedSettings().currency) ||
              DEFAULT_SETTINGS.currency,
          );
        }
      });

    const handleSettingsUpdated = (event: Event) => {
      const nextSettings = (event as CustomEvent<{ currency?: string }>).detail;
      setCurrencyCode(
        normalizeCurrencyCode(nextSettings?.currency) || DEFAULT_CURRENCY_CODE,
      );
    };

    window.addEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    };
  }, []);

  return {
    currencyCode,
    currencySuffix: getCurrencyInputSuffix(currencyCode),
    formatAmount: (amount: number | string | null | undefined, locale?: string) =>
      formatMoney(amount, currencyCode, { locale }),
  };
}
