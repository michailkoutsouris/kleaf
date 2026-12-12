import { useMemo } from "react";

import { STAFF_AVAILABILITY_KIND } from "./appointment-ui";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { InsetList, ListRow } from "@/components/ui/list";
import { CalendarXIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { RECURRENCE_FREQUENCY } from "@/components/ui/recurrence-fields";
import { SettingsEmptyState, SettingsPanel, SettingsSection } from "@/components/ui/settings-panel";
import { RECORD_DATE, formatDate, parseDateValue } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import type { Personnel } from "@/features/personnel/personnel-storage";
import type { StaffAvailabilityRecord } from "./staff-availability-storage";

type Props = {
  personnel: Personnel[];
  availability: StaffAvailabilityRecord[];
  onAdd: () => void;
  onEdit: (entry: StaffAvailabilityRecord) => void;
};

const dateLabel = (value: string) => formatDate(parseDateValue(value), RECORD_DATE);

/** One line of what an entry is: its dates, how it repeats, its hours, its note. */
function entrySummary(entry: StaffAvailabilityRecord) {
  const dates = entry.endDate !== entry.startDate ? `${dateLabel(entry.startDate)} – ${dateLabel(entry.endDate)}` : dateLabel(entry.startDate);
  const hours = entry.allDay ? t("All day") : `${entry.startTime}–${entry.endTime}`;
  return [
    STAFF_AVAILABILITY_KIND.label(entry.kind),
    dates,
    entry.recurrence ? RECURRENCE_FREQUENCY.label(entry.recurrence.frequency) : null,
    hours,
    entry.notes,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The staff availability entries (for some staff or everyone), each opened in ClosureDialog. */
export function StaffClosuresSettings({ personnel, availability, onAdd, onEdit }: Props) {
  const language = useLanguage();
  const nameById = useMemo(
    () => new Map(personnel.map((person) => [person.id, staffDisplay(person, language).name])),
    [personnel, language],
  );

  return (
    <SettingsSection
      title={t("Staff closures")}
      description={t("Time off and special working hours for staff members or everyone, once or repeating.")}
      actions={
        <AddRecordButton kind="staff_availability" type="button" variant="outline" onClick={onAdd} />
      }
    >
      {availability.length === 0 ? (
        <SettingsEmptyState icon={CalendarXIcon}>{t("No staff closures configured.")}</SettingsEmptyState>
      ) : (
        <SettingsPanel>
          <InsetList bare>
            {availability.map((entry) => (
              <ListRow
                key={entry.id}
                className="py-2 pr-2 pl-5"
                title={entry.everyone ? t("Everyone") : entry.personnelIds.flatMap((id) => nameById.get(id) ?? []).join(", ")}
                description={entrySummary(entry)}
                trailing={
                  <IconActionButton onClick={() => onEdit(entry)} aria-label={t(RECORD_WORDING.staff_availability.edit)}>
                    <PencilIcon />
                  </IconActionButton>
                }
              />
            ))}
          </InsetList>
        </SettingsPanel>
      )}
    </SettingsSection>
  );
}
