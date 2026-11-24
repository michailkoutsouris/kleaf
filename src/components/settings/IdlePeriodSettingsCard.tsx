import { useEffect, useState } from "react";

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
  IDLE_PERIOD_MINUTES,
  type DesktopError,
  type KorvinDesktop,
} from "@/lib/desktop";
import { t } from "@/lib/i18n";

const periodLabel = (minutes: number) =>
  ({
    1: t("1 minute"),
    5: t("5 minutes"),
    10: t("10 minutes"),
    15: t("15 minutes"),
    30: t("30 minutes"),
    60: t("1 hour"),
  })[minutes];

/**
 * Desktop app only: how long the business file stays unlocked with no input.
 * The main process keeps it on this computer and applies a new one at once.
 */
export function IdlePeriodSettingsCard({ api }: { api: KorvinDesktop }) {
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
      if (reply.status === 200) setMinutes(Number(value));
      else
        toast({
          title: t("Couldn't save changes"),
          description: t(
            (reply.body as DesktopError | null)?.message ||
              "Something went wrong. Please try again.",
          ),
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
            "The business file locks after this long with no typing or clicking in LM Korvin.",
          )}
        >
          <Select
            value={minutes === undefined ? undefined : String(minutes)}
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
}
