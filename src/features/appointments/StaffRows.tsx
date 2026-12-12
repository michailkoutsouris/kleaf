import { useMemo, type ReactNode } from "react";

import { DisclosureChevron } from "@/components/ui/collapsible";
import { CalendarDotsIcon } from "@/components/ui/phosphor-icons";
import { SettingsEmptyState } from "@/components/ui/settings-panel";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { isActiveStaff } from "@/features/personnel/staff-picker";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel } from "@/features/personnel/personnel-storage";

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
  const language = useLanguage();
  const active = useMemo(() => personnel.filter(isActiveStaff), [personnel]);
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
        const shown = staffDisplay(person, language);
        return (
          <div key={person.id} className="kleaf-staff-schedule-row">
            <button type="button" className="kleaf-staff-schedule-head" aria-expanded={open} onClick={() => onToggle(person)}>
              <span
                className="kleaf-schedule-dot"
                style={{ "--staff-color": shown.color } as React.CSSProperties}
                aria-hidden="true"
              />
              <span className="min-w-0 text-left">
                <strong>{shown.name}</strong>
                <small>{shown.subtitle}</small>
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
