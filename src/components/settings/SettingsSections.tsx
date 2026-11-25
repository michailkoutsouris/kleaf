import {
  Globe,
  Loader2,
  MoonStar,
  Save,
  SlidersHorizontal,
} from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import {
  SettingsButtonContent,
  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
} from "@/components/settings/SettingsButtonContent";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CurrencySelect } from "@/components/ui/currency-select";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MetricTile } from "@/components/ui/metric-tile";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { useAppTheme } from "@/hooks/use-app-theme";
import { businessCountryName } from "@/lib/business-countries";
import { t, type Language } from "@/lib/i18n";
import { APP_VERSION } from "@/lib/version";

interface SettingsOverviewMetricsProps {
  formattedBaseAmount: string;
  currencyLabel: string;
  isDark: boolean;
  language: Language;
}

const SettingsOverviewMetrics = ({
  formattedBaseAmount,
  currencyLabel,
  isDark,
  language,
}: SettingsOverviewMetricsProps) => {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <MetricTile
        title={t("Financial Settings")}
        value={
          <div className="space-y-1">
            <span className="block font-mono tabular-nums">
              {formattedBaseAmount}
            </span>
            <span className="block text-xs text-muted-foreground">
              {currencyLabel}
            </span>
          </div>
        }
        icon={SlidersHorizontal}
      />
      <MetricTile
        title={t("Theme")}
        value={isDark ? t("Dark") : t("Light")}
        icon={MoonStar}
      />
      <MetricTile
        title={t("Language")}
        value={language === "el" ? t("Greek") : t("English")}
        icon={Globe}
      />
    </div>
  );
};

interface SettingsCashRegisterSectionProps {
  /** The business country chosen at setup; null in a business file from before setup asked. */
  country?: string | null;
  baseAmount: number;
  /** The business currency; null until one is chosen. */
  currency: string | null;
  savingBaseAmount: boolean;
  onBaseAmountChange: (value: number) => void;
  onCurrencyChange: (value: string) => void;
  onSave: () => void;
}

const SettingsCashRegisterSection = ({
  country,
  baseAmount,
  currency,
  savingBaseAmount,
  onBaseAmountChange,
  onCurrencyChange,
  onSave,
}: SettingsCashRegisterSectionProps) => {
  return (
    <SettingsSection
      title={t("Financial Settings")}
      description={t(
        "Set the base register amount and the business currency",
      )}
      actions={
        <Button
          onClick={onSave}
          disabled={savingBaseAmount}
          size="settings-action"
          className={SETTINGS_MOBILE_ICON_BUTTON_CLASS}
          aria-label={savingBaseAmount ? t("Saving...") : t("Save Settings")}
          title={savingBaseAmount ? t("Saving...") : t("Save Settings")}
        >
          <SettingsButtonContent
            icon={
              savingBaseAmount ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )
            }
            label={savingBaseAmount ? t("Saving...") : t("Save Settings")}
          />
        </Button>
      }
    >
      <SettingsPanel>
        {/* Both rows are wideControl so the select and the money input stretch
            to the SAME column width — without it each cell hugs its own
            content and the two controls end up different sizes. */}
        {country ? (
          <SettingsRow
            wideControl
            title={t("Business country")}
            description={t("Chosen when this business file was created. Its country preset filled in the business currency, taxes and document rules.")}
          >
            <Input readOnly value={businessCountryName(country)} aria-label={t("Business country")} />
          </SettingsRow>
        ) : null}

        <SettingsRow
          wideControl
          title={t("Business currency")}
          description={t(
            "The one currency for every price, total and document in this business file",
          )}
        >
          <CurrencySelect
            id="organizationCurrency"
            value={currency ?? undefined}
            onValueChange={onCurrencyChange}
            disabled={savingBaseAmount}
          />
        </SettingsRow>

        <SettingsRow
          wideControl
          title={t("Base Register Amount")}
          description={t(
            "This amount will be subtracted from the register balance in calculations",
          )}
        >
          <MoneyInput
            id="baseAmount"
            currencyCode={currency}
            value={baseAmount}
            onChange={(event) => onBaseAmountChange(Number(event.target.value))}
            disabled={savingBaseAmount}
            min="0"
            step="10"
            aria-label={t("Base Register Amount")}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
};

interface SettingsDisplaySectionProps {
  isDark: boolean;
  loading: boolean;
  language: Language;
  onThemeChange: (value: string) => Promise<void> | void;
  onLanguageChange: (language: Language) => Promise<void> | void;
}

const SettingsDisplaySection = ({
  isDark,
  loading,
  language,
  onThemeChange,
  onLanguageChange,
}: SettingsDisplaySectionProps) => {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Display Settings")}</CardTitle>
        <CardDescription>
          {t("Customize the appearance of the application")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <FieldLabel htmlFor="theme">{t("Theme")}</FieldLabel>
          <Select
            value={isDark ? "dark" : "light"}
            disabled={loading}
            onValueChange={onThemeChange}
          >
            <SelectTrigger id="theme">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="light">{t("Light")}</SelectItem>
              <SelectItem value="dark">{t("Dark")}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            {t("Choose your preferred color scheme")}
          </p>
        </div>

        <div className="space-y-2 border-t pt-6">
          <FieldLabel htmlFor="language">{t("Language")}</FieldLabel>
          <Select
            value={language}
            disabled={loading}
            onValueChange={(value) => onLanguageChange(value as Language)}
          >
            <SelectTrigger id="language">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="el">{t("Greek (Ελληνικά)")}</SelectItem>
              <SelectItem value="en">{t("English")}</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">
            {t("Select your preferred language")}
          </p>
        </div>
      </CardContent>
    </Card>
  );
};

const SettingsAboutSection = () => {
  const { isDark } = useAppTheme();

  return (
    <SettingsSection title={t("Application Information")}>
      <SettingsPanel>
        <SettingsRow
          title={t("LM Korvin")}
          description={t(
            "LM Korvin is a business management platform for managing operations, customers, inventory, suppliers, and financial reporting in one workspace.",
          )}
        >
          <img
            src={isDark ? "/logo-dark.svg" : "/logo-light.svg"}
            alt={t("LM Korvin logo")}
            className="h-7 w-auto select-none"
            draggable="false"
          />
        </SettingsRow>
        <SettingsRow
          title={t("App version")}
          description={t("The build currently running in this browser.")}
        >
          <span className="font-mono text-sm tabular-nums text-muted-foreground">
            {APP_VERSION}
          </span>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
};

export { SettingsAboutSection, SettingsCashRegisterSection };
