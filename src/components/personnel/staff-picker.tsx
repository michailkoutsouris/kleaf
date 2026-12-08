import { useMemo } from "react";

import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { mapConvexPersonnel, type ConvexPersonnelRow, type Personnel } from "@/lib/storage";

/** The one meaning of "can be picked for new work": employed now and not switched off. */
export const isActiveStaff = (person: Personnel) => person.employmentStatus === "active" && person.isActive !== false;

interface StaffPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: Personnel) => void;
  /** The staff to list; left out, the picker reads them itself. */
  records?: Personnel[];
  /** Narrows the active staff further (those who can do a service). */
  filter?: (person: Personnel) => boolean;
}

/**
 * THE staff picker: active staff with their calendar colour, searchable by name
 * and department. The picked person stays listed even when no longer active,
 * so an old record still reads its name.
 */
export function useStaffPicker({ value, onChange, records, filter }: StaffPickerArgs): DomainPicker<Personnel> {
  const { data } = useRpcQuery<ConvexPersonnelRow[]>(api.personnel.listPersonnel, {}, { enabled: records === undefined });
  const read = useMemo(() => records ?? data?.map(mapConvexPersonnel), [records, data]);
  const [all, add] = useAddedRecords(read, (person) => person.id);
  const listed = useMemo(
    () => all.filter((person) => person.id === value || (isActiveStaff(person) && (!filter || filter(person)))),
    [all, value, filter],
  );
  const options = useMemo(
    () =>
      listed.map((person) => ({
        value: person.id,
        label: person.preferredName || person.fullName,
        description: person.department ?? person.officialTitleLabelEn ?? undefined,
        keywords: [person.fullName, person.department ?? ""],
        leftAdornment: <ColorDot color={person.calendarColor || DEFAULT_STAFF_COLOR} />,
      })),
    [listed],
  );
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((person) => person.id === id)),
      placeholder: t("Pick a staff member"),
      searchPlaceholder: t("Search..."),
      emptyLabel: t("No matches"),
    },
    quickAdd: {
      id: "personnel",
      label: t("New staff member"),
      icon: OPERATION_MODULE_ICONS.personnel,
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
