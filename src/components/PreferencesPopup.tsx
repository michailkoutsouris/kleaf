import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FormDialogShell } from "@/components/ui/form-dialog-shell";
import { SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsRow } from "@/components/ui/settings-panel";
import { LANGUAGES, setLanguage, t, useLanguage, type Language } from "@/lib/i18n";
import { setPreference, setTheme, THEME_LABELS, usePreference } from "@/lib/preferences";
import { masterKeyLabel, setMasterKey, useMasterKey } from "@/lib/keyboard-macros";
import { MASTER_KEYS, THEMES } from "@/shared/preferences";
import { cn } from "@/lib/utils";

function AppearanceExample({ palette, sharp = false }: { palette?: "light" | "dark" | "system"; sharp?: boolean }) {
  const panel = (scheme?: "light" | "dark") => (
    <span className={cn("kleaf-appearance-example-panel", scheme)}>
      <span className="kleaf-appearance-example-toolbar"><span /><span /></span>
      <span className="kleaf-appearance-example-sidebar"><span /><span /><span /></span>
      <span className="kleaf-appearance-example-content">
        <span className="kleaf-appearance-example-title" />
        <span className="kleaf-appearance-example-cards"><span /><span /></span>
      </span>
    </span>
  );

  return (
    <span className="kleaf-appearance-example" data-sharp={sharp || undefined} data-rounded={!palette && !sharp ? "" : undefined} aria-hidden="true">
      {palette === "system" ? <>{panel("light")}{panel("dark")}</> : panel(palette)}
    </span>
  );
}

/** A segment that shows its label over a small picture of the shell. */
const PICTURE_SEGMENT = "h-auto flex-col gap-2 p-2";

export function PreferencesPopup() {
  const [open, setOpen] = useState(false);
  const theme = usePreference("theme");
  const corners = usePreference("corners");
  const language = useLanguage();
  const masterKey = useMasterKey();

  return (
    <>
      <Button type="button" variant="quiet" size="icon" className="shrink-0" aria-label={t("Preferences")} onClick={() => setOpen(true)}>
        <SlidersHorizontalIcon aria-hidden="true" />
      </Button>
      <FormDialogShell
        open={open}
        onClose={() => setOpen(false)}
        title={t("Preferences")}
        description={t("Personalize kleaf on this computer.")}
        size="xl"
        allowDismiss
      >
        <div>
          <SettingsRow
            stacked
            title={t("Theme")}
            description={t("Choose a light or dark theme, or follow your system setting.")}
          >
            <SegmentedControl ariaLabel={t("Theme")} value={theme} fill itemClassName={PICTURE_SEGMENT}
              onValueChange={value => {
                const bounds = document.activeElement?.getBoundingClientRect();
                setTheme(value, bounds && { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
              }}
              items={THEMES.map(value => ({
                value,
                label: t(THEME_LABELS[value]),
                content: <><span>{t(THEME_LABELS[value])}</span><AppearanceExample palette={value} /></>,
              }))}
            />
          </SettingsRow>
          <SettingsRow
            stacked
            title={t("Corner style")}
            description={t("Choose rounded or square corners for the interface.")}
          >
            <SegmentedControl ariaLabel={t("Corner style")} value={corners} fill itemClassName={PICTURE_SEGMENT}
              onValueChange={value => setPreference("corners", value)}
              items={[
                { value: "rounded", label: t("Rounded corners"), content: <><span>{t("Rounded corners")}</span><AppearanceExample /></> },
                { value: "sharp", label: t("Sharp corners"), content: <><span>{t("Sharp corners")}</span><AppearanceExample sharp /></> },
              ]}
            />
          </SettingsRow>
          <SettingsRow
            title={t("Language")}
            description={t("Choose the language used in the app’s menus and labels.")}
          >
            <Select value={language} onValueChange={value => setLanguage(value as Language)}>
              <SelectTrigger aria-label={t("Language")} className="w-full min-w-[10rem]">
                <SelectValue><span lang={language}>{LANGUAGES[language].name}</span></SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {(Object.keys(LANGUAGES) as Language[]).map(code => (
                  <SelectItem key={code} value={code}>
                    <span lang={code}>{LANGUAGES[code].name}</span>
                    {"pending" in LANGUAGES[code].review ? (
                      <Badge tone="neutral" icon={null} className="ml-2">{t("Beta")}</Badge>
                    ) : null}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingsRow>
          <SettingsRow
            title={t("Master key")}
            description={t("Close Preferences to use navigation shortcuts. Hold the master key and press D for Dashboard, a number for a page, or a top-row letter for a tab.")}
          >
            <SegmentedControl ariaLabel={t("Master key")} value={masterKey} onValueChange={setMasterKey}
              items={MASTER_KEYS.map((key) => ({ value: key, label: masterKeyLabel(key).name, content: masterKeyLabel(key).short }))}
            />
          </SettingsRow>
        </div>
      </FormDialogShell>
    </>
  );
}
