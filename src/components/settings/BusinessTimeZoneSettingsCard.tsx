import { memo, useMemo, useState } from "react";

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
  businessTodayDate,
  formatDate,
  setBusinessTimeZone,
  timeZoneNames,
  useBusinessTimeZone,
} from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { saveBusinessTimeZone } from "@/lib/storage";

/**
 * The business file's time zone: what today, this month and a business
 * document's date are. A new business file starts with the computer's.
 * Memoized: the settings page re-renders on every keystroke, and the zone list is long.
 */
export const BusinessTimeZoneSettingsCard = memo(function BusinessTimeZoneSettingsCard() {
  const { toast } = useToast();
  const { data } = useRpcQuery<{ timeZone?: string }>(api.settings.getSettings, {});
  useBusinessTimeZone(); // re-render with the new today
  const [saving, setSaving] = useState(false);
  const current = data?.timeZone;
  const zones = useMemo(() => [...new Set([...(current ? [current] : []), ...timeZoneNames()])].sort(), [current]);

  const onChange = async (timeZone: string) => {
    setSaving(true);
    try {
      setBusinessTimeZone((await saveBusinessTimeZone(timeZone)).timeZone);
      toast({ title: t("Changes saved") });
    } catch (err) {
      toast({
        title: t("Couldn't save changes"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title={t("Business time zone")}
      description={t(
        "Today, this month and the dates of business documents follow this time zone. A new business file starts with the computer's.",
      )}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Time zone")}
          description={
            <span className="tabular-nums">
              {t("Today in this time zone: {{date}}").replace(
                "{{date}}",
                formatDate(businessTodayDate(), { dateStyle: "full" }),
              )}
            </span>
          }
        >
          <Select value={current} onValueChange={onChange} disabled={!current || saving}>
            <SelectTrigger aria-label={t("Time zone")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {zones.map((zone) => (
                <SelectItem key={zone} value={zone}>
                  {zone}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
});
