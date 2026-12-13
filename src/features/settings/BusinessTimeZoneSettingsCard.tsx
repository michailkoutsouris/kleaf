import { useMemo } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useBusiness } from "@/context/BusinessContext";
import { DAY_HEADING, businessTodayDate, formatDate, timeZoneNames } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { saveBusinessTimeZone } from "./settings-storage";
import { useSave } from "@/hooks/use-save";
import { LabelValue } from "@/components/ui/label-value";

/**
 * The business file's time zone: what today, this month and a business
 * document's date are. A new business file starts with the computer's.
 */
export function BusinessTimeZoneSettingsCard() {
  // The business follows the saved setting: the save's refresh brings the new today.
  const { timeZone: current } = useBusiness();
  const { saving, save, conflictDialog } = useSave();
  const zones = useMemo(() => [...new Set([...(current ? [current] : []), ...timeZoneNames()])].sort(), [current]);

  const onChange = (timeZone: string) => save((atVersion) => saveBusinessTimeZone(timeZone, atVersion));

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
            <>
              <LabelValue label={t("Today in this time zone")}>
                <span className="tabular-nums">{formatDate(businessTodayDate(current), DAY_HEADING)}</span>
              </LabelValue>
            </>
          }
        >
          <Select value={current} onValueChange={onChange} disabled={saving}>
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
      {conflictDialog}
    </SettingsSection>
  );
}
