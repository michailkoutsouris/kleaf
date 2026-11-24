import { useMemo, useState } from "react";
import {
  CheckCircle2,
  CircleOff,
  Euro,
  Loader2,
  Package,
  Tag,
} from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { FilterToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import { updateCatalogItem, type StoreCatalogItem } from "@/lib/storage";

interface PotentialSalesManagerProps {
  items: StoreCatalogItem[];
  canManage: boolean;
}

const currencyFormatter = new Intl.NumberFormat("el-GR", {
  style: "currency",
  currency: "EUR",
});

function formatPrice(value: number) {
  return currencyFormatter.format(Number.isFinite(value) ? value : 0);
}

function formatUnitLabel(unitLabel: string) {
  return unitLabel.trim() || t("Unit");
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

const PotentialSalesManager = ({
  items,
  canManage,
}: PotentialSalesManagerProps) => {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);

  const locale = getLanguage() === "en" ? "en-US" : "el-GR";
  const numberFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const normalizedSearch = search.trim().toLowerCase();
  const activePotentialCount = items.filter(
    (item) => item.isActive !== false && item.isPotentialSale !== false,
  ).length;

  const filteredItems = useMemo(() => {
    if (!normalizedSearch) {
      return items;
    }
    return items.filter((item) => getSearchText(item).includes(normalizedSearch));
  }, [items, normalizedSearch]);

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

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-lg font-medium">{t("Topic library")}</h3>
          <p className="text-sm text-muted-foreground">
            {t(
              "Choose which products and services can be used as appointment topics.",
            )}
          </p>
        </div>
        <EmptyState
          icon={<StaticModuleIcon module="sales" className="h-10 w-10" />}
          title={t("No appointment topics yet")}
          description={t(
            "Add products or services first, then make them available for appointments.",
          )}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="text-lg font-medium">{t("Topic library")}</h3>
          <p className="text-sm text-muted-foreground">
            {t(
              "Use the business catalog as the shared topic list for staff schedules and public booking.",
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-md border border-border bg-secondary/25 px-3 py-2 text-sm text-muted-foreground">
          <CheckCircle2 className="h-4 w-4 text-success" />
          <span className="font-mono tabular-nums text-foreground">
            {numberFormatter.format(activePotentialCount)}
          </span>
          <span>{t("Available Appointment Topics")}</span>
        </div>
      </div>

      <FilterToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t("Search appointment topics")}
        summary={t("Showing {{current}} of {{total}} appointment topics")
          .replace("{{current}}", numberFormatter.format(filteredItems.length))
          .replace("{{total}}", numberFormatter.format(items.length))}
      />

      {filteredItems.length === 0 ? (
        <EmptyState
          density="compact"
          icon={<StaticModuleIcon module="sales" className="h-10 w-10" />}
          title={t("No appointment topics match your search")}
          description={t(
            "Try adjusting your search or filters to find what you need.",
          )}
        />
      ) : (
        <div className="grid gap-3">
          {filteredItems.map((item) => {
            const enabled = item.isPotentialSale !== false;
            const acting = actingId === item.id;
            return (
              <Card key={item.id} className="bg-card">
                <CardContent className="px-4 py-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium">
                          {item.customName}
                        </span>
                        <Badge variant={enabled ? "success" : "secondary"}>
                          {enabled
                            ? t("Appointment topic")
                            : t("Not available for appointments")}
                        </Badge>
                        {item.isActive === false ? (
                          <Badge variant="secondary">
                            {t("Catalog inactive badge")}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Tag className="h-3.5 w-3.5" />
                          {item.categoryCode
                            ? `${item.categoryCode} - ${item.categoryLabel}`
                            : item.categoryLabel || t("Category")}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Package className="h-3.5 w-3.5" />
                          {t(item.itemType)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Euro className="h-3.5 w-3.5" />
                          {formatPrice(item.defaultPrice)} /{" "}
                          {formatUnitLabel(item.unitLabel)}
                        </span>
                      </div>
                      {item.linkedInventoryItemName ? (
                        <div className="text-xs text-muted-foreground">
                          {item.linkedInventoryItemName}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        {acting ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : enabled ? (
                          <CheckCircle2 className="h-4 w-4 text-success" />
                        ) : (
                          <CircleOff className="h-4 w-4" />
                        )}
                        <span>
                          {enabled
                            ? t("Appointment topic enabled")
                            : t("Appointment topic disabled")}
                        </span>
                      </div>
                      <Switch
                        checked={enabled}
                        disabled={!canManage || acting}
                        aria-label={
                          enabled
                            ? t("Disable appointment topic")
                            : t("Enable appointment topic")
                        }
                        onCheckedChange={(checked) =>
                          handleToggle(item, checked)
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default PotentialSalesManager;
