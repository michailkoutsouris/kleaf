import { Badge } from "@/components/ui/badge";
import { Circle, Monitor, Moon, SquareIcon, Sun } from "@/components/ui/phosphor-icons";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useKeyboardMacro } from "@/context/KeyboardMacroContext";
import { useUserPreferencesSync } from "@/context/UserPreferencesSyncContext";
import { useToast } from "@/hooks/use-toast";
import { desktop } from "@/lib/desktop";
import { LANGUAGES, t, type Language } from "@/lib/i18n";

export function PreferencesSettingsCard() {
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
    <SettingsSection title={t("Preferences")} description={t("Personalize kleaf on this computer.")}>
      <SettingsPanel>
        <SettingsRow
          title={t("Theme")}
          description={t("Choose a light or dark theme, or follow your system setting.")}
        >
          <SegmentedControl ariaLabel={t("Theme")} value={theme} square
            onValueChange={value => {
              if (value === theme) return;
              const bounds = document.activeElement?.getBoundingClientRect();
              const transition = bounds && {
                transitionOrigin: { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 },
              };
              void setThemePreference(value, transition).then(reportFailure);
            }}
            items={[
              { value: "light", label: t("Light mode"), content: <Sun aria-hidden="true" className="size-4" />, disabled: pending },
              { value: "system", label: t("System theme"), content: <Monitor aria-hidden="true" className="size-4" />, disabled: pending },
              { value: "dark", label: t("Dark mode"), content: <Moon aria-hidden="true" className="size-4" />, disabled: pending },
            ]}
          />
        </SettingsRow>
        <SettingsRow
          title={t("Corner style")}
          description={t("Choose rounded or square corners for the interface.")}
        >
          <SegmentedControl ariaLabel={t("Corner style")} value={borderRadius} square
            onValueChange={value => {
              if (value !== borderRadius) void setBorderRadiusPreference(value).then(reportFailure);
            }}
            items={[
              { value: "rounded", label: t("Rounded corners"), content: <Circle aria-hidden="true" className="size-4" />, disabled: pending },
              { value: "sharp", label: t("Sharp corners"), content: <SquareIcon aria-hidden="true" className="size-4" />, disabled: pending },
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
          description={t("Choose which modifier key to hold for navigation shortcuts.")}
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
      </SettingsPanel>
    </SettingsSection>
  );
}
