import { useMemo } from "react";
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
import { Plus } from "@/components/ui/phosphor-icons";

import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { SectionHeader } from "@/components/ui/section-header";
import { formatNumber } from "@/lib/formats";
import {
  OFFICIAL_JOB_TITLE_SOURCE,
  OFFICIAL_JOB_TITLES,
  type OfficialJobTitle,
} from "@/lib/official-job-titles";
import { getLanguage, t } from "@/lib/i18n";

interface OfficialJobTitleLibraryProps {
  onAddWithTitle: (title: OfficialJobTitle) => void;
}

const MAJOR_GROUPS = [
  { value: "0", label: "Armed forces occupations" },
  { value: "1", label: "Managers" },
  { value: "2", label: "Professionals" },
  { value: "3", label: "Technicians and associate professionals" },
  { value: "4", label: "Clerical support workers" },
  { value: "5", label: "Service and sales workers" },
  { value: "6", label: "Skilled agricultural, forestry and fishery workers" },
  { value: "7", label: "Craft and related trades workers" },
  { value: "8", label: "Plant and machine operators and assemblers" },
  { value: "9", label: "Elementary occupations" },
] as const;

const OfficialJobTitleLibrary = ({
  onAddWithTitle,
}: OfficialJobTitleLibraryProps) => {
  const language = getLanguage();

  const columns = useMemo<ColumnDef<OfficialJobTitle>[]>(() => {
    const labelOf = (title: OfficialJobTitle) =>
      language === "el" ? title.labelEl : title.labelEn;

    const defs: ColumnDef<OfficialJobTitle>[] = [
      {
        id: "title",
        accessorFn: (title) => labelOf(title),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Official Title")} />
        ),
        cell: ({ row }) => (
          <div className="max-w-[26rem] truncate">
            <DataTablePrimaryText>{labelOf(row.original)}</DataTablePrimaryText>
          </div>
        ),
        sortingFn: (a, b) =>
          labelOf(a.original).localeCompare(labelOf(b.original)),
        // The toolbar's text filter keeps the previous haystack search
        // across both languages, ESCO code and ISCO group.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "")
            .trim()
            .toLowerCase();
          if (!query) return true;
          const title = row.original;
          return [
            title.labelEn,
            title.labelEl,
            title.code,
            title.iscoCode,
            title.iscoGroup,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query);
        },
        meta: {
          label: t("Official Title"),
          variant: "text",
          placeholder: t("Search by title, ESCO code or ISCO group"),
        },
        enableHiding: false,
      },
      {
        id: "iscoGroup",
        accessorKey: "iscoGroup",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("ISCO group")} />
        ),
        cell: ({ row }) => (
          <div className="max-w-[20rem] truncate">
            <DataTableSecondaryText>{row.original.iscoGroup}</DataTableSecondaryText>
          </div>
        ),
        sortingFn: (a, b) =>
          a.original.iscoGroup.localeCompare(b.original.iscoGroup),
        meta: { label: t("ISCO group") },
      },
      {
        id: "code",
        accessorKey: "code",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("ESCO code")} />
        ),
        cell: ({ row }) => (
          <DataTableCodeText>
            ESCO {row.original.code} · ISCO-08 {row.original.iscoCode}
          </DataTableCodeText>
        ),
        sortingFn: (a, b) => a.original.code.localeCompare(b.original.code),
        meta: { label: t("ESCO code") },
      },
      {
        // Filter-only column (ISCO major group) — hidden via
        // initialState.columnVisibility, surfaced through the toolbar.
        id: "majorGroup",
        accessorFn: (title) => title.iscoCode.slice(0, 1),
        filterFn: arrIncludesExact,
        meta: {
          label: t("ISCO major group"),
          variant: "multiSelect",
          options: MAJOR_GROUPS.map((group) => ({
            value: group.value,
            label: t(group.label),
          })),
        },
        enableSorting: false,
        enableHiding: false,
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <DataTableIconActionButton
            aria-label={t("Add Personnel")}
            onClick={() => onAddWithTitle(row.original)}
          >
            <Plus className="h-4 w-4" />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 56,
    });

    return defs;
  }, [language, onAddWithTitle]);

  const data = useMemo(() => [...OFFICIAL_JOB_TITLES], []);

  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => row.uri,
    initialState: {
      sorting: [{ id: "title", desc: false }],
      columnVisibility: { majorGroup: false },
      // 3,043 static reference rows — a finite default keeps the library
      // snappy on open; "All" stays available in the pager.
      pagination: { pageIndex: 0, pageSize: 50 },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <section className="space-y-4">
      <SectionHeader
        className="pt-1"
        title={t("Official job title library")}
        description={t("Search ESCO official occupations and start a personnel record with the selected title.")}
      />
      <DataTable table={table} summaryLabel={t("job titles")}>
        <DataTableToolbar table={table} />
      </DataTable>
      <p className="text-xs text-muted-foreground">
        {OFFICIAL_JOB_TITLE_SOURCE.version} ·{" "}
        {formatNumber(OFFICIAL_JOB_TITLE_SOURCE.count)}{" "}
        {t("official occupations")}
      </p>
    </section>
  );
};

export default OfficialJobTitleLibrary;
