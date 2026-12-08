import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { FormDialogShell } from "@/components/ui/form-dialog-shell";
import { SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsRow } from "@/components/ui/settings-panel";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { useToast } from "@/hooks/use-toast";
import { desktop } from "@/lib/desktop";
import { LANGUAGES, t, type Language } from "@/lib/i18n";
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

export function PreferencesPopup() {
  const {
    theme, language, borderRadius, pendingFields,
    setThemePreference, setLanguagePreference, setBorderRadiusPreference,
  } = useUserPreferencesSync();
  const { masterKey, setMasterKey } = useKeyboardMacro();
  const { toast } = useToast();
  const platform = desktop?.windowChrome.platform;
  const mac = platform === "darwin" || (!platform && /Mac/.test(navigator.platform));
  const pending = pendingFields.theme || pendingFields.language || pendingFields.borderRadius;

  function reportFailure(result: { success: boolean; error?: string }) {
    if (!result.success) {
      toast({
        variant: "destructive",
        title: t("Couldn't save changes"),
        description: t(result.error || "Failed to update preferences"),
      });
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={t("Preferences")}>
          <SlidersHorizontalIcon aria-hidden="true" />
        </Button>
      </DialogTrigger>
      <FormDialogShell
        title={t("Preferences")}
        description={t("Personalize kleaf on this computer.")}
        contentClassName="sm:max-w-xl"
        allowDismiss
      >
        <div className="max-sm:[&_[data-settings-row]]:grid-cols-1 max-sm:[&_[data-settings-row]>:last-child]:justify-self-start">
          <SettingsRow
            stacked
            title={t("Theme")}
            description={t("Choose a light or dark theme, or follow your system setting.")}
          >
            <SegmentedControl ariaLabel={t("Theme")} value={theme}
              className="w-full" itemClassName="h-auto min-w-0 flex-1 flex-col gap-2 p-2 text-center"
              onValueChange={value => {
                if (value === theme) return;
                const bounds = document.activeElement?.getBoundingClientRect();
                const transition = bounds && {
                  transitionOrigin: { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 },
                };
                void setThemePreference(value, transition).then(reportFailure);
              }}
              items={[
                { value: "light", label: t("Light mode"), content: <><span>{t("Light mode")}</span><AppearanceExample palette="light" /></>, disabled: pending },
                { value: "system", label: t("System theme"), content: <><span>{t("System theme")}</span><AppearanceExample palette="system" /></>, disabled: pending },
                { value: "dark", label: t("Dark mode"), content: <><span>{t("Dark mode")}</span><AppearanceExample palette="dark" /></>, disabled: pending },
              ]}
            />
          </SettingsRow>
          <SettingsRow
            stacked
            title={t("Corner style")}
            description={t("Choose rounded or square corners for the interface.")}
          >
            <SegmentedControl ariaLabel={t("Corner style")} value={borderRadius}
              className="w-full" itemClassName="h-auto min-w-0 flex-1 flex-col gap-2 p-2 text-center"
              onValueChange={value => {
                if (value !== borderRadius) void setBorderRadiusPreference(value).then(reportFailure);
              }}
              items={[
                { value: "rounded", label: t("Rounded corners"), content: <><span>{t("Rounded corners")}</span><AppearanceExample /></>, disabled: pending },
                { value: "sharp", label: t("Sharp corners"), content: <><span>{t("Sharp corners")}</span><AppearanceExample sharp /></>, disabled: pending },
              ]}
            />
          </SettingsRow>
          <SettingsRow
            title={t("Language")}
            description={t("Choose the language used in the app’s menus and labels.")}
          >
            <Select value={language} disabled={pending}
              onValueChange={value => void setLanguagePreference(value as Language).then(reportFailure)}>
              <SelectTrigger aria-label={t("Language")} className="w-full min-w-[10rem]">
                <SelectValue><span lang={language}>{LANGUAGES[language].name}</span></SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {(Object.keys(LANGUAGES) as Language[]).map(code => (
                  <SelectItem key={code} value={code}>
                    <span lang={code}>{LANGUAGES[code].name}</span>
                    {"pending" in LANGUAGES[code].review ? (
                      <Badge variant="secondary" icon={null} className="ml-2">{t("Beta")}</Badge>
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
              className="h-[var(--control-h)]" itemClassName="h-[calc(var(--control-h)-0.375rem)] px-2.5"
              items={[
                { value: "control", label: "Ctrl", content: "CTRL" },
                { value: "alt", label: mac ? "Option" : "Alt", content: mac ? "OPT" : "ALT" },
                { value: "meta", label: mac ? "Command" : "Super", content: mac ? "CMD" : platform === "win32" ? "WIN" : "SUPER" },
              ]}
            />
          </SettingsRow>
        </div>
      </FormDialogShell>
    </Dialog>
  );
}
