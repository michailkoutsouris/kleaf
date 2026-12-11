import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { PlusIcon } from "@/components/ui/phosphor-icons";

import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableCodeText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { SectionHeader } from "@/components/ui/section-header";
import { formatNumber } from "@/lib/formats";
import {
  OFFICIAL_JOB_TITLE_SOURCE,
  OFFICIAL_JOB_TITLES,
  type OfficialJobTitle,
} from "@/lib/official-job-titles";
import { officialTitleCodes, officialTitleLabel } from "@/components/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";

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
  const language = useLanguage();

  const columns = useMemo<ColumnDef<OfficialJobTitle>[]>(() => {
    const labelOf = (title: OfficialJobTitle) => officialTitleLabel({ en: title.labelEn, el: title.labelEl }, language);

    const defs: ColumnDef<OfficialJobTitle>[] = [
      {
        id: "title",
        accessorFn: (title) => labelOf(title),
        cell: ({ row }) => <DataTablePrimaryText>{labelOf(row.original)}</DataTablePrimaryText>,
        sortingFn: (a, b) =>
          labelOf(a.original).localeCompare(labelOf(b.original)),
        meta: {
          label: t("Official Title"),
          truncate: true,
          variant: "text",
          // Both languages, whichever the app shows.
          search: (title) => [title.labelEn, title.labelEl, title.code, title.iscoCode, title.iscoGroup],
          placeholder: t("Search by title, ESCO code or ISCO group"),
        },
        enableHiding: false,
      },
      {
        id: "iscoGroup",
        accessorKey: "iscoGroup",
        cell: ({ row }) => <DataTableSecondaryText>{row.original.iscoGroup}</DataTableSecondaryText>,
        sortingFn: (a, b) =>
          a.original.iscoGroup.localeCompare(b.original.iscoGroup),
        meta: { label: t("ISCO group"), truncate: true },
      },
      {
        id: "code",
        accessorKey: "code",
        cell: ({ row }) => (
          <DataTableCodeText>{officialTitleCodes(row.original)}</DataTableCodeText>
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

    defs.push(
      rowActionsColumn<OfficialJobTitle>(
        (row) => (
          <IconActionButton aria-label={t("Add Personnel")} onClick={() => onAddWithTitle(row)}>
            <PlusIcon />
          </IconActionButton>
        ),
        { buttons: 1 },
      ),
    );

    return defs;
  }, [language, onAddWithTitle]);

  const data = useMemo(() => [...OFFICIAL_JOB_TITLES], []);

  const table = useDataTable({
    data,
    columns,
    getRowId: (row) => row.uri,
    initialState: {
      sorting: [{ id: "title", desc: false }],
      columnVisibility: { majorGroup: false },
    },
  });

  return (
    <section className="space-y-4">
      <SectionHeader
        className="pt-1"
        description={t("Search ESCO official occupations and start a personnel record with the selected title.")}
      />
      <DataTable table={table} onRowClick={onAddWithTitle}>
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
