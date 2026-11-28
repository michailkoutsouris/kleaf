import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import {
  DataTableAmountText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { t } from "@/lib/i18n";
import { updateCatalogItem, type StoreCatalogItem } from "@/lib/storage";
import { formatUnitLabel } from "@/lib/unit-options";

interface PotentialSalesManagerProps {
  items: StoreCatalogItem[];
}

/** The item's unit in the interface language. */
function formatItemUnit(unitLabel: string) {
  return formatUnitLabel(unitLabel) || t("Unit");
}

function getSearchText(item: StoreCatalogItem) {
  return [
    item.customName,
    item.id,
    item.templateName,
    item.categoryCode,
    item.categoryLabel,
    item.itemType,
    item.linkedInventoryItemName,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

/** The catalog as the list of appointment topics: a switch per item says whether it can be booked. */
const PotentialSalesManager = ({
  items,
}: PotentialSalesManagerProps) => {
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const { formatAmount: formatPrice } = useOrganizationCurrency();

  const handleToggle = async (item: StoreCatalogItem, checked: boolean) => {
    setActingId(item.id);
    try {
      await updateCatalogItem(item.id, { isPotentialSale: checked });
      toast({
        title: checked ? t("Appointment topic enabled") : t("Appointment topic disabled"),
        description: checked
          ? t("This catalog item can now be assigned to staff and offered for appointments.")
          : t("This catalog item is no longer available as an appointment topic."),
      });
    } catch (error) {
      toast({
        title: t("Unable to update appointment topic"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const columns = useMemo<ColumnDef<StoreCatalogItem>[]>(
    () => [
      {
        id: "topic",
        accessorKey: "customName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Appointment topic")} />
        ),
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <DataTablePrimaryText>{row.original.customName}</DataTablePrimaryText>
            {row.original.isActive === false ? (
              <Badge variant="secondary" icon={null}>{t("Catalog inactive badge")}</Badge>
            ) : null}
          </span>
        ),
        filterFn: (row, _columnId, value) =>
          getSearchText(row.original).includes(String(value ?? "").trim().toLowerCase()),
        meta: {
          label: t("Appointment topic"),
          variant: "text",
          placeholder: t("Search appointment topics"),
        },
        enableHiding: false,
      },
      {
        id: "category",
        accessorFn: (item) => item.categoryLabel ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Category")} />
        ),
        cell: ({ row }) =>
          row.original.categoryLabel ? (
            <DataTableSecondaryText>
              {row.original.categoryCode
                ? `${row.original.categoryCode} - ${row.original.categoryLabel}`
                : row.original.categoryLabel}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("Category") },
      },
      {
        id: "type",
        accessorFn: (item) => t(item.itemType),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <DataTableSecondaryText>{t(row.original.itemType)}</DataTableSecondaryText>
        ),
        meta: { label: t("Type") },
      },
      {
        id: "price",
        accessorFn: (item) => Number(item.defaultPrice ?? 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Price")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatPrice(row.original.defaultPrice)} / {formatItemUnit(row.original.unitLabel)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Price") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Appointment topic")}</span>,
        cell: ({ row }) => {
          const item = row.original;
          const enabled = item.isPotentialSale !== false;
          return (
            <div className="flex justify-end">
              <Switch
                checked={enabled}
                disabled={actingId === item.id}
                aria-label={
                  enabled
                    ? t("Disable appointment topic")
                    : t("Enable appointment topic")
                }
                onCheckedChange={(checked) => void handleToggle(item, checked)}
              />
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 72,
      },
    ],
    // handleToggle only reads what it is passed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actingId, formatPrice],
  );

  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "topic", desc: false }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  return (
    <div className="space-y-4">
      <SectionHeader className="pt-1" title={t("Topic library")} />
      {items.length === 0 ? (
        <DataTableZeroState
          icon={<StaticModuleIcon module="sales" />}
          title={t("No appointment topics yet")}
          description={t(
            "Add products or services first, then make them available for appointments.",
          )}
        />
      ) : (
        <DataTable
          table={table}
          summaryLabel={t("appointment topics")}
          emptyContent={t("No appointment topics match your search")}
        >
          <DataTableToolbar table={table} />
        </DataTable>
      )}
    </div>
  );
};

export default PotentialSalesManager;
