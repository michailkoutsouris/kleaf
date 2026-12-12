import { LIST_MAX } from "@/shared/field-limits";
import { snapshotValue } from "@/shared/history-snapshot";
import { useMemo, useRef, type ReactNode } from "react";

import { FieldSection } from "@/components/ui/field";
import { FactList } from "@/components/ui/page-header";
import { DataTableExpandedTable, DataTableExpandedTableHead, DataTableExpandedTableHeader } from "@/components/ui/data-table/data-table-expansion";
import { DataTablePrimaryText, DataTableSecondaryText } from "@/components/ui/data-table-content";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RECORD_DATE_TIME, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { PurchaseOrderItem } from "./purchase-orders-storage";

/** One step in an order's history: the creation, or a change of the fields followed. */
export type OrderChange = {
  id: string;
  at: number;
  isCreate: boolean;
  /** The followed fields as this step set them, by their record (camelCase) names. */
  after: Record<string, unknown>;
};

/**
 * What the purchase order and expense detail dialogs both read: the row last
 * shown (kept while the dialog closes, so it leaves with its content), the
 * full order with its lines, and, oldest first, the History entries that
 * created it or changed one of `fields` (a constant: it keys the memo).
 */
export function useOrderDetail<T extends { id: string }>(row: T | null, open: boolean, fields: string[]) {
  const shown = useRef(row);
  if (row) shown.current = row;
  const view = row ?? shown.current;
  const enabled = open && Boolean(view?.id);
  const { data: full } = useRpcQuery(api.purchaseOrders.getPurchaseOrder, { id: view?.id }, { enabled });
  const { data: activity } = useRpcQuery(
    api.activity.list,
    { entityId: view ? String(view.id) : "", limit: LIST_MAX.activity },
    { enabled },
  );
  const changes = useMemo(() => {
    const changed: OrderChange[] = [];
    for (const entry of activity?.entries ?? []) {
      if (entry.entityType !== "purchase_order" || snapshotValue(entry.after, fields[0]!) == null) continue;
      const isCreate = !entry.before || entry.action === "create";
      // Missing reads as 0, so an amount first written as 0 is not a change.
      if (isCreate || fields.some((field) => String(snapshotValue(entry.before, field) ?? 0) !== String(snapshotValue(entry.after, field) ?? 0))) {
        const after = Object.fromEntries(fields.map((field) => [field, snapshotValue(entry.after, field)]));
        changed.push({ id: entry.id, at: entry.createdAt, isCreate, after });
      }
    }
    // activity.list is newest first.
    return changed.reverse();
  }, [activity, fields]);
  return { view, full, changes };
}

/** An order's history from its creation: what each step set, when and by whom. */
export function OrderHistory({ title, changes, label }: { title: string; changes: OrderChange[]; label: (change: OrderChange) => ReactNode }) {
  if (changes.length === 0) return null;
  return (
    <FieldSection title={title} stacked>
      <FactList
        items={changes.map((change) => ({
          label: (
            <span className="inline-flex items-center gap-2">
              {label(change)}
              {change.isCreate ? t("Created") : null}
            </span>
          ),
          value: (
            <span className="whitespace-nowrap font-normal text-muted-foreground">
              {formatDate(change.at, RECORD_DATE_TIME)}
            </span>
          ),
        }))}
      />
    </FieldSection>
  );
}

/**
 * An order's lines, read-only: THE line list of a purchase order or expense,
 * in its detail dialogs and its expanded table row (`expanded`: the list-table
 * look inside a DataTableExpandedPanel). `received` adds what has come in and
 * what is still to come.
 */
export function OrderLines({
  items,
  money,
  received = false,
  expanded = false,
}: {
  items: PurchaseOrderItem[];
  money: (value: number) => string;
  received?: boolean;
  expanded?: boolean;
}) {
  const Frame = expanded ? DataTableExpandedTable : Table;
  const Head = expanded ? DataTableExpandedTableHead : TableHead;
  const heads = (
    <>
      <Head>{t("Item")}</Head>
      <Head align="right">{t("Ordered")}</Head>
      {received ? <Head align="right">{t("Received")}</Head> : null}
      {received ? <Head align="right">{t("Remaining")}</Head> : null}
      <Head align="right">{t("Unit cost")}</Head>
      <Head align="right">{t("Line total")}</Head>
    </>
  );
  return (
    <Frame>
      {expanded ? (
        <DataTableExpandedTableHeader>{heads}</DataTableExpandedTableHeader>
      ) : (
        <TableHeader>
          <TableRow>{heads}</TableRow>
        </TableHeader>
      )}
      <TableBody>
        {items.map((item, index) => {
          const receivedQuantity = item.quantityReceived ?? 0;
          return (
            <TableRow key={item.id ?? `${item.itemId}-${index}`}>
              <TableCell>
                <DataTablePrimaryText>{item.itemName || item.description || t("Item")}</DataTablePrimaryText>
                {item.sku ? <DataTableSecondaryText>{item.sku}</DataTableSecondaryText> : null}
              </TableCell>
              <TableCell numeric>{item.quantityOrdered}</TableCell>
              {received ? <TableCell numeric>{receivedQuantity}</TableCell> : null}
              {received ? <TableCell numeric>{Math.max(0, item.quantityOrdered - receivedQuantity)}</TableCell> : null}
              <TableCell numeric>{money(item.unitPrice)}</TableCell>
              <TableCell numeric>{money(item.lineTotal)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Frame>
  );
}
