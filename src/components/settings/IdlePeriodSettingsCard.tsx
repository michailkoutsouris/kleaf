import { useEffect, useState } from "react";

import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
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
import { useToast } from "@/hooks/use-toast";
import {
  desktopErrorText,
  IDLE_PERIOD_MINUTES,
} from "@/lib/desktop";
import { formatNumber } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";

// The period in words in the interface language, so any period settings offer has its label.
const periodLabel = (minutes: number) =>
  minutes % 60 === 0
    ? formatNumber(minutes / 60, { style: "unit", unit: "hour", unitDisplay: "long" }, getLanguage())
    : formatNumber(minutes, { style: "unit", unit: "minute", unitDisplay: "long" }, getLanguage());

/**
 * Desktop app only: how long the business file stays unlocked with no input.
 * The main process keeps it on this computer and applies a new one at once.
 */
export const IdlePeriodSettingsCard = desktopOnly(function IdlePeriodSettingsCard({ api }: DesktopProps) {
  const { toast } = useToast();
  const [minutes, setMinutes] = useState<number>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api.idlePeriod().then(setMinutes);
  }, [api]);

  const save = async (value: string) => {
    setSaving(true);
    try {
      const reply = await api.setIdlePeriod(Number(value));
      if (reply.status === 200) {
        setMinutes(Number(value));
        toast({ title: t("Changes saved"), description: periodLabel(Number(value)) });
      } else
        toast({
          title: t("Couldn't save changes"),
          description: desktopErrorText(reply.body),
          variant: "destructive",
        });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title={t("Lock")}
      description={t(
        "The business file also locks when the computer sleeps and, on macOS and Windows, when its screen locks.",
      )}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Idle period")}
          description={t(
            "The business file locks after this long with no typing or clicking in kleaf.",
          )}
        >
          <Select
            value={minutes === undefined ? "" : String(minutes)}
            onValueChange={save}
            disabled={minutes === undefined || saving}
          >
            <SelectTrigger aria-label={t("Idle period")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {IDLE_PERIOD_MINUTES.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {periodLabel(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
});
