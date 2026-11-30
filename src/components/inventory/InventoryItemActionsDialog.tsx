import { useEffect, useState } from "react";

import {
  ACTION_TONES,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import { ArrowsLeftRight, Barcode, ClipboardList, Trash2 } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import type { InventoryItem } from "@/lib/storage";

interface InventoryItemActionsDialogProps {
  /** The item whose actions are open; null closes the dialog. */
  item: InventoryItem | null;
  onClose: () => void;
  onCountStock: (item: InventoryItem) => void;
  onTransferStock: (item: InventoryItem) => void;
  onViewTracking: (item: InventoryItem) => void;
  onDelete: (item: InventoryItem) => void;
}

type ItemAction = ActionsDialogOption & { run: (item: InventoryItem) => void };

/**
 * What is done to an inventory item now and then: its row keeps the two
 * frequent actions (adjust stock, edit) and opens this for the rest.
 */
export function InventoryItemActionsDialog({
  item,
  onClose,
  onCountStock,
  onTransferStock,
  onViewTracking,
  onDelete,
}: InventoryItemActionsDialogProps) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (item) setSelectedKey(null);
  }, [item]);

  const stock: ItemAction[] = [
    {
      key: "count",
      icon: ClipboardList,
      accent: ACTION_TONES.neutral,
      title: t("Count Stock"),
      description: t("Enter what is on the shelf; the recorded stock is set to the count."),
      run: onCountStock,
    },
    {
      key: "transfer",
      icon: ArrowsLeftRight,
      accent: ACTION_TONES.neutral,
      title: t("Transfer stock"),
      description: t("Move part of this item's stock to another location."),
      run: onTransferStock,
    },
    ...(item?.trackingMode
      ? [
          {
            key: "tracking",
            icon: Barcode,
            accent: ACTION_TONES.neutral,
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
  const record: ItemAction[] = [
    {
      key: "delete",
      icon: Trash2,
      accent: ACTION_TONES.danger,
      title: t("Delete item"),
      description: t("Removes the item with its stock history. You confirm before anything is deleted."),
      run: onDelete,
    },
  ];

  const submit = () => {
    const selected = [...stock, ...record].find((option) => option.key === selectedKey);
    if (!item || !selected) return;
    onClose();
    selected.run(item);
  };

  return (
    <ActionsDialog
      open={item !== null}
      onClose={onClose}
      title={t("Item actions")}
      description={item ? `${item.name} (${item.sku})` : undefined}
      sections={[
        { key: "stock", title: t("Stock"), options: stock },
        { key: "record", title: t("Item"), options: record },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
      submitLabel={t("Continue")}
    />
  );
}
