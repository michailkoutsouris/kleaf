import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import {
  DataTableAmountText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/lib/toast";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { t, useLanguage } from "@/lib/i18n";
import { updateCatalogItem, type StoreCatalogItem } from "@/lib/catalog-storage";
import { formatUnitLabel } from "@/lib/unit-options";
import { ZeroState } from "@/components/ui/state";
import { CATALOG_ITEM_TYPE } from "@/components/catalog/catalog-ui";

interface AppointmentTopicsManagerProps {
  items: StoreCatalogItem[];
}

/** The item's unit in the interface language. */
function formatItemUnit(unitLabel: string) {
  return formatUnitLabel(unitLabel) || t("Unit");
}

const searchFields = (item: StoreCatalogItem) => [
  item.customName,
  item.id,
  item.templateName,
  item.categoryCode,
  item.categoryLabel,
  item.itemType,
];

/** The catalog as the list of appointment topics: a switch per item says whether it can be booked. */
const AppointmentTopicsManager = ({
  items,
}: AppointmentTopicsManagerProps) => {
  const language = useLanguage();
  const [actingId, setActingId] = useState<string | null>(null);
  const { formatAmount: formatPrice } = useOrganizationCurrency();

  const handleToggle = async (item: StoreCatalogItem, checked: boolean) => {
    setActingId(item.id);
    try {
      await updateCatalogItem(item.id, { isAppointmentTopic: checked });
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
        cell: ({ row }) => (
          <span className="flex min-w-0 items-center gap-2">
            <DataTablePrimaryText>{row.original.customName}</DataTablePrimaryText>
            {row.original.isActive === false ? (
              <Badge tone="neutral" icon={null}>{t("Inactive")}</Badge>
            ) : null}
          </span>
        ),
        meta: {
          label: t("Appointment topic"),
          variant: "text",
          placeholder: t("Search appointment topics"),
          search: searchFields,
        },
        enableHiding: false,
      },
      {
        id: "category",
        accessorFn: (item) => item.categoryLabel ?? "",
        cell: ({ row }) =>
          row.original.categoryLabel ? (
            <DataTableSecondaryText>
              {row.original.categoryCode
                ? `${row.original.categoryCode} - ${row.original.categoryLabel}`
                : row.original.categoryLabel}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Category") },
      },
      {
        id: "type",
        accessorFn: (item) => CATALOG_ITEM_TYPE.label(item.itemType),
        cell: ({ row }) => (
          <DataTableSecondaryText>{CATALOG_ITEM_TYPE.label(row.original.itemType)}</DataTableSecondaryText>
        ),
        meta: { label: t("Type") },
      },
      {
        id: "price",
        accessorFn: (item) => Number(item.defaultPrice ?? 0),
        cell: ({ row }) => (
          <DataTableAmountText>
            {formatPrice(row.original.defaultPrice)} / {formatItemUnit(row.original.unitLabel)}
          </DataTableAmountText>
        ),
        meta: { label: t("Price"), align: "right" },
      },
      rowActionsColumn<StoreCatalogItem>(
        (item) => {
          const enabled = item.isAppointmentTopic !== false;
          return (
            <Switch
              checked={enabled}
              disabled={actingId === item.id}
              aria-label={enabled ? t("Disable appointment topic") : t("Enable appointment topic")}
              onCheckedChange={(checked) => void handleToggle(item, checked)}
            />
          );
        },
        // A switch is wider than one icon button.
        { buttons: 2 },
      ),
    ],
    [actingId, formatPrice, language],
  );

  const table = useDataTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "topic", desc: false }],
    },
  });

  return (
    <div className="space-y-4">
      {items.length === 0 ? (
        <ZeroState
          icon={<StaticModuleIcon module="appointments" />}
          title={t("No appointment topics yet")}
          description={t(
            "Add products or services first, then make them available for appointments.",
          )}
        />
      ) : (
        <DataTable
          table={table}
          emptyContent={t("No appointment topics match your search")}
        >
          <DataTableToolbar table={table} />
        </DataTable>
      )}
    </div>
  );
};

export default AppointmentTopicsManager;
