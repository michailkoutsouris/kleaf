import { useMemo } from "react";

import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { staffDisplay } from "@/components/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Personnel } from "@/lib/personnel-storage";

/** The one meaning of "can be picked for new work": employed now. */
export const isActiveStaff = (person: Personnel) => person.employmentStatus === "active";

interface StaffPickerArgs {
  /** The picked id, or ids for a picker of several (`multiple` on the EntityPicker). */
  value: string | readonly string[];
  /** Gets the picked id ("" for none) and its record; with several, the one just picked (a quick-added one). */
  onChange: (id: string, record?: Personnel) => void;
  /** The staff to list; left out, the picker reads them itself. */
  records?: Personnel[];
  /** Narrows the active staff further (those who can do a service). */
  filter?: (person: Personnel) => boolean;
}

/**
 * THE staff picker: active staff with their calendar colour, searchable by name
 * and department. The picked people stay listed even when no longer active,
 * so an old record still reads their names.
 */
export function useStaffPicker({ value, onChange, records, filter }: StaffPickerArgs): DomainPicker<Personnel> {
  const language = useLanguage();
  const { data } = useRpcQuery<Personnel[]>(api.personnel.listPersonnel, {}, { enabled: records === undefined });
  const [all, add] = useAddedRecords(records ?? data, (person) => person.id);
  const listed = useMemo(() => {
    const picked = typeof value === "string" ? [value] : value;
    return all.filter((person) => picked.includes(person.id) || (isActiveStaff(person) && (!filter || filter(person))));
  }, [all, value, filter]);
  const options = useMemo(
    () =>
      listed.map((person) => {
        const shown = staffDisplay(person, language);
        return {
          value: person.id,
          label: shown.name,
          description: shown.subtitle || undefined,
          keywords: [person.fullName, person.department ?? ""],
          leftAdornment: <ColorDot color={shown.color} />,
        };
      }),
    [listed, language],
  );
  return {
    records: all,
    picker: {
      options,
      value: typeof value === "string" ? value : undefined,
      onChange: (id) => onChange(id, all.find((person) => person.id === id)),
      placeholder: t("Pick a staff member"),
      searchPlaceholder: t("Search"),
      emptyLabel: t("No matches"),
    },
    quickAdd: {
      id: "personnel",
      label: t("New staff member"),
      icon: MODULES.personnel.icon,
      render: ({ close }) => (
        <PersonnelDialog
          open
          onClose={close}
          onSaved={(created) => {
            add(created);
            onChange(created.id, created);
          }}
        />
      ),
    },
  };
}
