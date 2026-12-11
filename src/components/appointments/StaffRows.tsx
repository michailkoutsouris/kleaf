import { useMemo, type ReactNode } from "react";

import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import { DisclosureChevron } from "@/components/ui/collapsible";
import { CalendarDotsIcon } from "@/components/ui/phosphor-icons";
import { SettingsEmptyState } from "@/components/ui/settings-panel";
import { t } from "@/lib/i18n";
import type { Personnel } from "@/lib/personnel-storage";

type Props = {
  personnel: Personnel[];
  /** The one open row; its editor shows under it. */
  openId: string | null;
  onToggle: (person: Personnel) => void;
  /** The short line at the row's end (working days, number of topics). */
  summary: (person: Personnel) => ReactNode;
  editor: (person: Personnel) => ReactNode;
};

/**
 * A row per active staff member that opens an editor under it: the one
 * shape of the working-hours and appointment-topics editors.
 */
export function StaffRows({ personnel, openId, onToggle, summary, editor }: Props) {
  const active = useMemo(() => personnel.filter((person) => person.employmentStatus === "active"), [personnel]);
  if (active.length === 0) {
    return (
      <SettingsEmptyState icon={CalendarDotsIcon}>
        {t("Add an active staff member to configure appointment availability.")}
      </SettingsEmptyState>
    );
  }
  return (
    <div className="kleaf-staff-schedule-table">
      {active.map((person) => {
        const open = person.id === openId;
        return (
          <div key={person.id} className="kleaf-staff-schedule-row">
            <button type="button" className="kleaf-staff-schedule-head" aria-expanded={open} onClick={() => onToggle(person)}>
              <span
                className="kleaf-schedule-dot"
                style={{ "--staff-color": person.calendarColor || DEFAULT_STAFF_COLOR } as React.CSSProperties}
                aria-hidden="true"
              />
              <span className="min-w-0 text-left">
                <strong>{person.preferredName || person.fullName}</strong>
                <small>{person.department || person.officialTitleLabelEn}</small>
              </span>
              <span className="kleaf-staff-schedule-summary">{summary(person)}</span>
              <DisclosureChevron open={open} />
            </button>
            {open ? <div className="kleaf-staff-schedule-editor">{editor(person)}</div> : null}
          </div>
        );
      })}
    </div>
  );
}
