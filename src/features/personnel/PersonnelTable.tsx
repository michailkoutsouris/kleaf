import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import { useMemo } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { PERSONNEL_EMPLOYMENT_TYPE, PERSONNEL_PAY_TYPE, PERSONNEL_STATUS, staffDisplay } from "./personnel-ui";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { VocabularyBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableCodeText, DataTableContactLink, DataTableDateText, DataTablePlaceholder, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { useRowDelete } from "@/hooks/use-row-delete";
import { formatDate } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { taxIdLabel } from "@/lib/tax-id-warning";
import { useBusiness } from "@/context/BusinessContext";
import { deletePersonnel, type Personnel } from "./personnel-storage";
import { RECORD_WORDING } from "@/lib/record-wording";

/** The filters a metric tile opens this table with (useTileFilters). */
export const PERSONNEL_FILTERS = {
  active: [{ id: "employment", value: ["active"] }],
  onLeave: [{ id: "employment", value: ["on_leave"] }],
} satisfies Record<string, TileFilters>;

interface PersonnelTableProps {
  personnel: Personnel[];
  onEdit: (personnel: Personnel) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const PersonnelTable = ({
  personnel,
  onEdit,
  filterRequest,
}: PersonnelTableProps) => {
  const remove = useRowDelete<Personnel>(personnel, (person, options) => deletePersonnel(person.id, options), {
    kind: "personnel",
    rowId: (person) => person.id,
    name: (person) => person.fullName,
  });
  const askDelete = remove.ask;
  const language = useLanguage();
  const { countryAlpha2 } = useBusiness();

  const columns = useMemo<ColumnDef<Personnel>[]>(() => {
    const titleOf = (person: Personnel) => staffDisplay(person, language).title;
    const byFullName = (left: Personnel, right: Personnel) =>
      left.fullName.localeCompare(right.fullName);

    const defs: ColumnDef<Personnel>[] = [
      {
        id: "personnel",
        accessorKey: "fullName",
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.fullName}</DataTablePrimaryText>
        ),
        sortingFn: (a, b) => byFullName(a.original, b.original),
        meta: {
          label: t("Personnel"),
          variant: "text",
          search: (person) => [
            person.fullName,
            person.preferredName,
            person.email,
            person.phone,
            person.department,
            person.officialTitleCode,
            person.iscoCode,
            person.officialTitleLabelEn,
            person.officialTitleLabelEl,
          ],
          searchPhones: (person) => [person.phone],
          placeholder: t(RECORD_WORDING.personnel.search),
        },
        enableHiding: false,
      },
      {
        id: "taxId",
        accessorFn: (person) => person.taxId ?? "",
        cell: ({ row }) =>
          row.original.taxId ? (
            <DataTableCodeText>{row.original.taxId}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: taxIdLabel(countryAlpha2) },
      },
      {
        id: "officialTitle",
        accessorFn: (person) => titleOf(person),
        cell: ({ row }) =>
          titleOf(row.original) ? (
            titleOf(row.original)
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) =>
          titleOf(a.original).localeCompare(titleOf(b.original)) ||
          byFullName(a.original, b.original),
        meta: { label: t("Official Title"), truncate: true },
      },
      {
        id: "titleCode",
        accessorFn: (person) => person.officialTitleCode ?? "",
        cell: ({ row }) =>
          staffDisplay(row.original, language).codes ? (
            <DataTableCodeText>{staffDisplay(row.original, language).codes}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("ESCO code") },
      },
      {
        id: "employmentType",
        accessorKey: "employmentType",
        cell: ({ row }) => PERSONNEL_EMPLOYMENT_TYPE.label(row.original.employmentType),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Employment Type"),
          variant: "multiSelect",
          options: PERSONNEL_EMPLOYMENT_TYPE.options(),
        },
      },
      {
        id: "department",
        accessorFn: (person) => person.department ?? "",
        cell: ({ row }) =>
          row.original.department || <DataTablePlaceholder />,
        sortingFn: (a, b) =>
          (a.original.department ?? "").localeCompare(
            b.original.department ?? "",
          ) || byFullName(a.original, b.original),
        meta: { label: t("Department") },
      },
      {
        id: "employment",
        accessorKey: "employmentStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => {
          const status = row.original.employmentStatus;
          return (
            <VocabularyBadge vocabulary={PERSONNEL_STATUS} value={status} />
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Personnel Status"),
          variant: "multiSelect",
          options: PERSONNEL_STATUS.options(),
        },
      },
      {
        id: "payType",
        accessorFn: (person) => person.payType ?? "",
        cell: ({ row }) =>
          row.original.payType ? PERSONNEL_PAY_TYPE.label(row.original.payType) : <DataTablePlaceholder />,
        meta: { label: t("Pay Type") },
      },
      {
        id: "email",
        accessorFn: (person) => person.email ?? "",
        cell: ({ row }) => <DataTableContactLink kind="email" value={row.original.email} />,
        meta: { label: t("Email"), truncate: true },
      },
      {
        id: "phone",
        accessorFn: (person) => person.phone ?? "",
        cell: ({ row }) => <DataTableContactLink kind="phone" value={row.original.phone} />,
        meta: { label: t("Phone") },
      },
      {
        id: "startDate",
        accessorFn: (person) => person.startDate ?? "",
        cell: ({ row }) =>
          row.original.startDate ? (
            <DataTableDateText>{formatDate(row.original.startDate)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Start Date") },
      },
      {
        id: "endDate",
        accessorFn: (person) => person.endDate ?? "",
        cell: ({ row }) =>
          row.original.endDate ? (
            <DataTableDateText>{formatDate(row.original.endDate)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("End Date") },
      },
      rowActionsColumn<Personnel>(
        (row) => (
          <>
            <IconActionButton
              type="button"
              aria-label={t(RECORD_WORDING.personnel.edit)}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              type="button"
              tone="danger"
              aria-label={t(RECORD_WORDING.personnel.delete)}
              onClick={() => askDelete(row)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ];

    return defs;
  }, [language, countryAlpha2, onEdit, askDelete]);

  const table = useDataTable({
    data: personnel,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "personnel", desc: false }],
      // One click away in Columns: what is rarely needed at a glance.
      columnVisibility: { taxId: false, payType: false, email: false, endDate: false },
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        onRowClick={onEdit}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} exportName="staff" />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.personnel.delete)}
      />
    </>
  );
};

export default PersonnelTable;
