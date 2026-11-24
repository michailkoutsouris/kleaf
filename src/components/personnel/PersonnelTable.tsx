import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  CheckCircle2,
  CircleOff,
  Mail,
  PauseCircle,
  Pencil,
  Phone,
  Trash2,
  UsersRound,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";
import { format } from "date-fns";
import { el } from "date-fns/locale";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { useToast } from "@/hooks/use-toast";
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
  canManage?: boolean;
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
  return format(new Date(date), "dd/MM/yyyy", { locale: el });
};

const formatPhoneHref = (phone: string) =>
  `tel:${phone.replace(/[^\d+]/g, "")}`;

const statusBadgeConfig: Record<
  PersonnelStatus,
  { icon: LucideIcon; variant: "success" | "warning" | "secondary" }
> = {
  active: { icon: CheckCircle2, variant: "success" },
  on_leave: { icon: PauseCircle, variant: "warning" },
  offboarded: { icon: CircleOff, variant: "secondary" },
};

const PersonnelTable = ({
  personnel,
  onEdit,
  canManage = true,
}: PersonnelTableProps) => {
  const { toast } = useToast();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    id: string | null;
    name: string | null;
  }>({ open: false, id: null, name: null });
  const [isDeleting, setIsDeleting] = useState(false);

  const language = getLanguage();

  const handleDelete = async () => {
    if (!deleteDialog.id) {
      return;
    }
    setIsDeleting(true);
    try {
      await deletePersonnel(deleteDialog.id);
      toast({
        title: t("Personnel removed"),
        description: t("The personnel record has been removed."),
      });
      setDeleteDialog({ open: false, id: null, name: null });
    } catch {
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
      language === "el"
        ? person.officialTitleLabelEl
        : person.officialTitleLabelEn;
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
          <DataTableTextStack>
            <DataTablePrimaryText>{row.original.fullName}</DataTablePrimaryText>
            <DataTableSecondaryText>
              {row.original.taxId
                ? `${t("Tax ID")}: ${row.original.taxId}`
                : t("No Tax ID")}
            </DataTableSecondaryText>
          </DataTableTextStack>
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
        id: "officialTitle",
        accessorFn: (person) => titleOf(person),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Official Title")} />
        ),
        cell: ({ row }) => {
          const person = row.original;
          return (
            <div className="max-w-[22rem]">
              <DataTableTextStack>
                <div className="flex min-w-0 items-center gap-2">
                  <Badge variant="secondary">{t(person.employmentType)}</Badge>
                  <DataTablePrimaryText className="min-w-0 flex-1">
                    {titleOf(person)}
                  </DataTablePrimaryText>
                </div>
                <DataTableSecondaryText>
                  ESCO {person.officialTitleCode} · ISCO-08 {person.iscoCode}
                </DataTableSecondaryText>
              </DataTableTextStack>
            </div>
          );
        },
        sortingFn: (a, b) =>
          titleOf(a.original).localeCompare(titleOf(b.original)) ||
          byFullName(a.original, b.original),
        // The old "Employment Type" filter section: the type badge lives in
        // this column, so its faceted filter matches on employmentType.
        filterFn: (row, _columnId, value) => {
          const selected = value as PersonnelEmploymentType[] | undefined;
          return (
            !selected?.length || selected.includes(row.original.employmentType)
          );
        },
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
          row.original.department ? (
            <DataTableTextStack>
              <DataTablePrimaryText>
                {row.original.department}
              </DataTablePrimaryText>
              <DataTableSecondaryText>
                {row.original.workLocation || t("No location")}
              </DataTableSecondaryText>
            </DataTableTextStack>
          ) : (
            <DataTablePlaceholder>{t("Not Set")}</DataTablePlaceholder>
          ),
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
          <DataTableColumnHeader column={column} label={t("Employment")} />
        ),
        cell: ({ row }) => {
          const person = row.original;
          const config = statusBadgeConfig[person.employmentStatus];
          const Icon = config.icon;
          return (
            <div className="flex flex-col items-start gap-1.5">
              <Badge variant={config.variant} icon={Icon}>
                {t(person.employmentStatus)}
              </Badge>
              <DataTableSecondaryText>
                {person.payType ? t(person.payType) : t("Not Set")}
              </DataTableSecondaryText>
            </div>
          );
        },
        sortingFn: (a, b) => {
          const key = (person: Personnel) =>
            `${t(person.employmentStatus)} ${person.payType ? t(person.payType) : ""}`;
          return (
            key(a.original).localeCompare(key(b.original)) ||
            byFullName(a.original, b.original)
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
        id: "contact",
        accessorFn: (person) => person.email ?? person.phone ?? "",
        header: () => <span>{t("Contact")}</span>,
        cell: ({ row }) => {
          const person = row.original;
          return person.email || person.phone ? (
            <div className="flex min-w-0 flex-col items-start gap-1">
              {person.email ? (
                <a
                  href={`mailto:${person.email}`}
                  onClick={(event) => event.stopPropagation()}
                  className="inline-flex max-w-full items-center gap-2 whitespace-nowrap text-[0.9rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
                >
                  <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{person.email}</span>
                </a>
              ) : null}
              {person.phone ? (
                <a
                  href={formatPhoneHref(person.phone)}
                  onClick={(event) => event.stopPropagation()}
                  className="inline-flex max-w-full items-center gap-2 whitespace-nowrap text-[0.9rem] font-medium leading-5 text-foreground transition-colors hover:text-primary"
                >
                  <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{person.phone}</span>
                </a>
              ) : null}
            </div>
          ) : (
            <DataTablePlaceholder>{t("No contact")}</DataTablePlaceholder>
          );
        },
        enableSorting: false,
        meta: { label: t("Contact") },
      },
      {
        id: "dates",
        accessorFn: (person) => person.startDate ?? "",
        header: () => <span>{t("Dates")}</span>,
        cell: ({ row }) => {
          const person = row.original;
          return person.startDate || person.endDate ? (
            <DataTableTextStack>
              <DataTableDateText>
                {formatDate(person.startDate)}
              </DataTableDateText>
              {person.endDate ? (
                <DataTableSecondaryText>
                  {t("Ends")} {formatDate(person.endDate)}
                </DataTableSecondaryText>
              ) : null}
            </DataTableTextStack>
          ) : (
            <DataTableCodeText>-</DataTableCodeText>
          );
        },
        enableSorting: false,
        meta: { label: t("Dates") },
      },
    ];

    // Viewers get no actions column at all — an always-present column would
    // pin an empty sticky strip to the right edge for them.
    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-1">
            <DataTableIconActionButton
              type="button"
              aria-label={t("Edit Personnel")}
              onClick={() => onEdit(row.original)}
            >
              <Pencil className="h-4 w-4" />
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
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      });
    }

    return defs;
  }, [canManage, language, onEdit]);

  const table = useReactTable({
    data: personnel,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "personnel", desc: false }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (personnel.length === 0) {
    return (
      <DataTableZeroState
        icon={<UsersRound className="h-10 w-10" />}
        title={t("No personnel found")}
        description={t("Adjust your search or filters.")}
      />
    );
  }

  return (
    <>
      <DataTable table={table} summaryLabel={t("Personnel").toLowerCase()}>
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
