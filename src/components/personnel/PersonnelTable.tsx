import { useMemo } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { PERSONNEL_EMPLOYMENT_TYPE, PERSONNEL_PAY_TYPE, PERSONNEL_STATUS } from "@/components/personnel/personnel-ui";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { useRowDelete } from "@/hooks/use-row-delete";
import { formatDate as formatLocaleDate } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";
import {
  deletePersonnel,
  type Personnel,
} from "@/lib/storage";

interface PersonnelTableProps {
  personnel: Personnel[];
  onEdit: (personnel: Personnel) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const formatDate = (date: string | null | undefined) => {
  if (!date) {
    return "";
  }
  return formatLocaleDate(date);
};

const formatPhoneHref = (phone: string) =>
  `tel:${phone.replace(/[^\d+]/g, "")}`;

const PersonnelTable = ({
  personnel,
  onEdit,
  filterRequest,
}: PersonnelTableProps) => {
  const remove = useRowDelete<Personnel>(personnel, (person) => deletePersonnel(person.id), {
    rowId: (person) => person.id,
    name: (person) => person.fullName,
  });
  const language = getLanguage();

  const columns = useMemo<ColumnDef<Personnel>[]>(() => {
    const titleOf = (person: Personnel) =>
      (language === "el"
        ? person.officialTitleLabelEl
        : person.officialTitleLabelEn) ?? "";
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
            person.workLocation,
            person.officialTitleCode,
            person.iscoCode,
            person.officialTitleLabelEn,
            person.officialTitleLabelEl,
          ],
          placeholder: t("Search personnel"),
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
        meta: { label: t("Tax ID") },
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
          row.original.officialTitleCode || row.original.iscoCode ? (
            <DataTableCodeText>
              ESCO {row.original.officialTitleCode} · ISCO-08 {row.original.iscoCode}
            </DataTableCodeText>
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
        id: "workLocation",
        accessorFn: (person) => person.workLocation ?? "",
        cell: ({ row }) =>
          row.original.workLocation || <DataTablePlaceholder />,
        meta: { label: t("Work Location") },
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
            <Badge tone={PERSONNEL_STATUS.tone(status)} icon={PERSONNEL_STATUS.icon(status)}>
              {PERSONNEL_STATUS.label(status)}
            </Badge>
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
        cell: ({ row }) =>
          row.original.email ? (
            <a
              href={`mailto:${row.original.email}`}
              className="hover:text-accent-text hover:underline"
            >
              {row.original.email}
            </a>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Email") },
      },
      {
        id: "phone",
        accessorFn: (person) => person.phone ?? "",
        cell: ({ row }) =>
          row.original.phone ? (
            <a
              href={formatPhoneHref(row.original.phone)}
              className="tabular-nums hover:text-accent-text hover:underline"
            >
              {row.original.phone}
            </a>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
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
    ];

    defs.push(
      rowActionsColumn<Personnel>(
        (row) => (
          <>
            <IconActionButton
              type="button"
              aria-label={t("Edit Personnel")}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              type="button"
              tone="danger"
              aria-label={t("Delete Personnel")}
              onClick={() => remove.ask(row)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    );

    return defs;
  }, [language, onEdit, remove.ask]);

  const table = useDataTable({
    data: personnel,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "personnel", desc: false }],
      // One click away in Columns: what is rarely needed at a glance.
      columnVisibility: { taxId: false, workLocation: false, payType: false, email: false, endDate: false },
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        onRowClick={onEdit}
        summaryLabel={t("Personnel").toLowerCase()}
        pendingRowIds={remove.pendingRowIds}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete Personnel")}
        description={t("Are you sure you want to delete this personnel record?")}
      />
    </>
  );
};

export default PersonnelTable;
