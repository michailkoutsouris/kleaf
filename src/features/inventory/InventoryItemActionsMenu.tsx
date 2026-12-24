import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import { ArrowsLeftRightIcon, BarcodeIcon, ClipboardTextIcon, PrinterIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import type { InventoryItem } from "./inventory-storage";
import { trackedNotCounted } from "./inventory-ui";
import { labelProblem } from "./label-document";

interface InventoryItemActionsMenuProps {
  item: InventoryItem;
  onCountStock: (item: InventoryItem) => void;
  onTransferStock: (item: InventoryItem) => void;
  onViewTracking: (item: InventoryItem) => void;
  onPrintLabels: (item: InventoryItem) => void;
  onDelete: (item: InventoryItem) => void;
}

type ItemAction = ActionsMenuOption & { run: (item: InventoryItem) => void };

/**
 * What is done to an inventory item now and then: its row keeps the two
 * frequent actions (adjust stock, edit) and lists the rest in this menu.
 */
export function InventoryItemActionsMenu({
  item,
  onCountStock,
  onTransferStock,
  onViewTracking,
  onPrintLabels,
  onDelete,
}: InventoryItemActionsMenuProps) {
  const stock: ItemAction[] = [
    {
      key: "count",
      icon: ClipboardTextIcon,
      tone: "neutral",
      title: t("Count stock"),
      description: t("Enter what is on the shelf; the recorded stock is set to the count."),
      enabled: !item.trackingMode,
      reason: trackedNotCounted(item),
      run: onCountStock,
    },
    {
      key: "transfer",
      icon: ArrowsLeftRightIcon,
      tone: "neutral",
      title: t("Transfer stock"),
      description: t("Move part of this item's stock to another location."),
      run: onTransferStock,
    },
    ...(item.trackingMode
      ? [
          {
            key: "tracking",
            icon: BarcodeIcon,
            tone: "neutral" as const,
            title: item.trackingMode === "lot" ? t("Lot register") : t("Serial register"),
            description:
              item.trackingMode === "lot"
                ? t("The lots received, what is left of each and when it expires.")
                : t("Every serial number received, its status and its warranty."),
            run: onViewTracking,
          },
        ]
      : []),
  ];
  const noLabel = labelProblem(item.barcode);
  const record: ItemAction[] = [
    {
      key: "labels",
      icon: PrinterIcon,
      tone: "neutral",
      title: t("Print labels"),
      description: t("Labels with its name, price and barcode, for a label printer."),
      enabled: noLabel === null,
      reason: noLabel ? t(noLabel) : undefined,
      run: onPrintLabels,
    },
    {
      key: "delete",
      icon: TrashIcon,
      tone: "danger",
      title: t(RECORD_WORDING.inventory_item.delete),
      description: t("Removes the item with its stock history. You confirm before anything is deleted."),
      run: onDelete,
    },
  ];

  return (
    <ActionsMenu
      sections={[
        { key: "stock", title: t("Stock"), options: stock },
        { key: "record", title: t("Item"), options: record },
      ]}
      onAction={(key) => [...stock, ...record].find((option) => option.key === key)?.run(item)}
    />
  );
}
