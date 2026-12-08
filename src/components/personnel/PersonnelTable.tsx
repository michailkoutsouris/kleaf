import { useEffect, useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
} from "@tanstack/react-table";
import { CheckCircleIcon, ProhibitIcon, PauseCircleIcon, PencilIcon, TrashIcon, type PhosphorIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate as formatLocaleDate } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";
import {
  deletePersonnel,
  type Personnel,
  type PersonnelEmploymentType,
  type PersonnelStatus,
} from "@/lib/storage";

interface PersonnelTableProps {
  personnel: Personnel[];
  onEdit: (personnel: Personnel) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const employmentTypes: PersonnelEmploymentType[] = [
  "full_time",
  "part_time",
  "seasonal",
  "contractor",
  "temporary",
  "intern",
];

const statusFilters: PersonnelStatus[] = ["active", "on_leave", "offboarded"];

const formatDate = (date: string | null | undefined) => {
  if (!date) {
    return "";
  }
  return formatLocaleDate(date);
};

const formatPhoneHref = (phone: string) =>
  `tel:${phone.replace(/[^\d+]/g, "")}`;

const statusBadgeConfig: Record<
  PersonnelStatus,
  { icon: PhosphorIcon; variant: "warning" | "secondary" | "outline" }
> = {
  // The common status is neutral; colour is for the one that needs a look.
  active: { icon: CheckCircleIcon, variant: "secondary" },
  on_leave: { icon: PauseCircleIcon, variant: "warning" },
  offboarded: { icon: ProhibitIcon, variant: "outline" },
};

const PersonnelTable = ({
  personnel,
  onEdit,
  filterRequest,
}: PersonnelTableProps) => {
  const { toast } = useToast();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    id: string | null;
    name: string | null;
  }>({ open: false, id: null, name: null });
  const [isDeleting, setIsDeleting] = useState(false);
  // The row being deleted steps back at once and stays so until the list is
  // read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setPendingRowIds(new Set()), [personnel]);

  const language = getLanguage();

  const handleDelete = async () => {
    if (!deleteDialog.id) {
      return;
    }
    setIsDeleting(true);
    setPendingRowIds(new Set([deleteDialog.id]));
    try {
      await deletePersonnel(deleteDialog.id);
      toast({
        title: t("Personnel removed"),
        description: t("The personnel record has been removed."),
        actions: [toastLinks.history()],
      });
      setDeleteDialog({ open: false, id: null, name: null });
    } catch {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete record"),
        description: t("Failed to delete personnel record"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Personnel")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.fullName}</DataTablePrimaryText>
        ),
        sortingFn: (a, b) => byFullName(a.original, b.original),
        // The toolbar's text filter replicates the previous multi-field
        // search across identity, contact, department and title fields.
        filterFn: (row, _columnId, value) => {
          const normalizedSearch = String(value ?? "")
            .trim()
            .toLowerCase();
          if (!normalizedSearch) return true;
          const person = row.original;
          const searchHaystack = [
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
            titleOf(person),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return searchHaystack.includes(normalizedSearch);
        },
        meta: {
          label: t("Personnel"),
          variant: "text",
          placeholder: t("Search personnel"),
        },
        enableHiding: false,
      },
      {
        id: "taxId",
        accessorFn: (person) => person.taxId ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Tax ID")} />
        ),
        cell: ({ row }) =>
          row.original.taxId ? (
            <DataTableCodeText>{row.original.taxId}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("Tax ID") },
      },
      {
        id: "officialTitle",
        accessorFn: (person) => titleOf(person),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Official Title")} />
        ),
        cell: ({ row }) =>
          titleOf(row.original) ? (
            <div className="max-w-[18rem] truncate">{titleOf(row.original)}</div>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) =>
          titleOf(a.original).localeCompare(titleOf(b.original)) ||
          byFullName(a.original, b.original),
        meta: { label: t("Official Title") },
      },
      {
        id: "titleCode",
        accessorFn: (person) => person.officialTitleCode ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("ESCO code")} />
        ),
        cell: ({ row }) =>
          row.original.officialTitleCode || row.original.iscoCode ? (
            <DataTableCodeText>
              ESCO {row.original.officialTitleCode} · ISCO-08 {row.original.iscoCode}
            </DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("ESCO code") },
      },
      {
        id: "employmentType",
        accessorKey: "employmentType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Employment Type")} />
        ),
        cell: ({ row }) => t(row.original.employmentType),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Employment Type"),
          variant: "multiSelect",
          options: employmentTypes.map((value) => ({
            value,
            label: t(value),
          })),
        },
      },
      {
        id: "department",
        accessorFn: (person) => person.department ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Department")} />
        ),
        cell: ({ row }) =>
          row.original.department || <DataTablePlaceholder>—</DataTablePlaceholder>,
        sortingFn: (a, b) =>
          (a.original.department ?? "").localeCompare(
            b.original.department ?? "",
          ) || byFullName(a.original, b.original),
        meta: { label: t("Department") },
      },
      {
        id: "workLocation",
        accessorFn: (person) => person.workLocation ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Work Location")} />
        ),
        cell: ({ row }) =>
          row.original.workLocation || <DataTablePlaceholder>—</DataTablePlaceholder>,
        meta: { label: t("Work Location") },
      },
      {
        id: "employment",
        accessorKey: "employmentStatus",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => {
          const config = statusBadgeConfig[row.original.employmentStatus];
          return (
            <Badge variant={config.variant} icon={config.icon}>
              {t(row.original.employmentStatus)}
            </Badge>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Personnel Status"),
          variant: "multiSelect",
          options: statusFilters.map((value) => ({
            value,
            label: t(value),
            icon: statusBadgeConfig[value].icon,
          })),
        },
      },
      {
        id: "payType",
        accessorFn: (person) => person.payType ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Pay Type")} />
        ),
        cell: ({ row }) =>
          row.original.payType ? t(row.original.payType) : <DataTablePlaceholder>—</DataTablePlaceholder>,
        meta: { label: t("Pay Type") },
      },
      {
        id: "email",
        accessorFn: (person) => person.email ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Email")} />
        ),
        cell: ({ row }) =>
          row.original.email ? (
            <a
              href={`mailto:${row.original.email}`}
              onClick={(event) => event.stopPropagation()}
              className="hover:text-accent-text hover:underline"
            >
              {row.original.email}
            </a>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("Email") },
      },
      {
        id: "phone",
        accessorFn: (person) => person.phone ?? "",
        header: () => <span>{t("Phone")}</span>,
        cell: ({ row }) =>
          row.original.phone ? (
            <a
              href={formatPhoneHref(row.original.phone)}
              onClick={(event) => event.stopPropagation()}
              className="tabular-nums hover:text-accent-text hover:underline"
            >
              {row.original.phone}
            </a>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("Phone") },
      },
      {
        id: "startDate",
        accessorFn: (person) => person.startDate ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Start Date")} />
        ),
        cell: ({ row }) =>
          row.original.startDate ? (
            <DataTableDateText>{formatDate(row.original.startDate)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("Start Date") },
      },
      {
        id: "endDate",
        accessorFn: (person) => person.endDate ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("End Date")} />
        ),
        cell: ({ row }) =>
          row.original.endDate ? (
            <DataTableDateText>{formatDate(row.original.endDate)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("End Date") },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <DataTableIconActionButton
            type="button"
            aria-label={t("Edit Personnel")}
            onClick={() => onEdit(row.original)}
          >
            <PencilIcon className="h-4 w-4" />
          </DataTableIconActionButton>
          <DataTableIconActionButton
            type="button"
            tone="danger"
            aria-label={t("Delete Personnel")}
            onClick={() =>
              setDeleteDialog({
                open: true,
                id: row.original.id,
                name: row.original.fullName,
              })
            }
          >
            <TrashIcon className="h-4 w-4" />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 88,
    });

    return defs;
  }, [language, onEdit]);

  const table = useReactTable({
    data: personnel,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "personnel", desc: false }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
      // One click away in Columns: what is rarely needed at a glance.
      columnVisibility: { taxId: false, workLocation: false, payType: false, email: false, endDate: false },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        onRowClick={onEdit}
        summaryLabel={t("Personnel").toLowerCase()}
        pendingRowIds={pendingRowIds}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Personnel")}
        description={t("Are you sure you want to delete this personnel record?")}
        itemName={deleteDialog.name ?? undefined}
        onConfirm={handleDelete}
        onCancel={() => setDeleteDialog({ open: false, id: null, name: null })}
        isLoading={isDeleting}
      />
    </>
  );
};

export default PersonnelTable;
