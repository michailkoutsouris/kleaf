import { ActionsMenu } from "@/components/ui/actions-menu";
import { ClockIcon, PrinterIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { CLOSED_REPAIR_ORDER_STATUSES } from "@/shared/vocabularies";
import type { RepairOrderRecord } from "./vehicles-storage";

/** What is done to a repair order now and then: its row keeps completing, invoicing and editing as buttons. */
export function RepairOrderActionsMenu({
  order,
  busy,
  onPrint,
  onHours,
  onDelete,
}: {
  order: RepairOrderRecord;
  busy: boolean;
  onPrint: (order: RepairOrderRecord) => void;
  onHours: (order: RepairOrderRecord) => void;
  onDelete: (order: RepairOrderRecord) => void;
}) {
  const actions: Record<string, (order: RepairOrderRecord) => void> = { print: onPrint, hours: onHours, delete: onDelete };
  return (
    <ActionsMenu
      disabled={busy}
      sections={[
        {
          key: "work",
          title: t("Work"),
          options: [
            {
              key: "print",
              icon: PrinterIcon,
              tone: "neutral",
              title: t("Print repair order"),
              description: t("An estimate for the customer or a job card for the workshop. A cancelled one is not printed."),
              enabled: order.status !== "cancelled",
            },
            { key: "hours", icon: ClockIcon, tone: "neutral", title: t("Job hours"), description: t("Record who worked on a repair order, on which day and for how long.") },
          ],
        },
        {
          key: "record",
          title: t("Repair order"),
          options: [
            {
              key: "delete",
              icon: TrashIcon,
              tone: "danger",
              title: t(RECORD_WORDING.repair_order.delete),
              // Also the reason shown while it is off.
              description: t("An invoiced or cancelled repair order is not deleted."),
              enabled: !CLOSED_REPAIR_ORDER_STATUSES.includes(order.status),
            },
          ],
        },
      ]}
      onAction={(key) => actions[key]?.(order)}
    />
  );
}
