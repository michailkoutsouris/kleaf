import { useMemo, useRef, type ReactNode } from "react";

import { FieldSection } from "@/components/ui/field";
import { FactList } from "@/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { PurchaseOrder, PurchaseOrderItem } from "@/lib/storage";

type ActivityEntry = {
  id: string;
  createdAt: number;
  actorName?: string | null;
  action: string;
  entityType?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

/** One step in an order's history: the creation, or a change of the fields followed. */
export type OrderChange = {
  id: string;
  at: number;
  actor?: string;
  isCreate: boolean;
  after: Record<string, unknown>;
};

/**
 * What the purchase order and expense detail dialogs both read: the row last
 * shown (kept while the dialog closes, so it leaves with its content), the
 * full order with its lines, and, oldest first, the History entries that
 * created it or changed one of `fields` (a constant: it keys the memo).
 */
export function useOrderDetail<T extends { id: string | number }>(row: T | null, open: boolean, fields: string[]) {
  const shown = useRef(row);
  if (row) shown.current = row;
  const view = row ?? shown.current;
  const enabled = open && Boolean(view?.id);
  const { data: full } = useRpcQuery<PurchaseOrder | null>(api.purchaseOrders.getPurchaseOrder, { id: view?.id }, { enabled });
  const { data: activity } = useRpcQuery<{ entries: ActivityEntry[] }>(
    api.activity.list,
    { entityPublicId: view ? String(view.id) : "", limit: 300 },
    { enabled },
  );
  const changes = useMemo(() => {
    const changed: OrderChange[] = [];
    for (const entry of activity?.entries ?? []) {
      if (entry.entityType !== "purchase_order" || entry.after?.[fields[0]] == null) continue;
      const isCreate = !entry.before || entry.action === "create";
      // Missing reads as 0, so an amount first written as 0 is not a change.
      if (isCreate || fields.some((field) => String(entry.before?.[field] ?? 0) !== String(entry.after?.[field] ?? 0))) {
        changed.push({ id: entry.id, at: entry.createdAt, actor: entry.actorName ?? undefined, isCreate, after: entry.after });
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
              {formatDate(change.at, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
              {change.actor ? ` · ${change.actor}` : ""}
            </span>
          ),
        }))}
      />
    </FieldSection>
  );
}

/** An order's lines, read-only; `received` adds what has come in so far. */
export function OrderLines({ items, money, received = false }: { items: PurchaseOrderItem[]; money: (value: number) => string; received?: boolean }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Item")}</TableHead>
          <TableHead align="right">{t("Ordered")}</TableHead>
          {received ? <TableHead align="right">{t("Received")}</TableHead> : null}
          <TableHead align="right">{t("Unit cost")}</TableHead>
          <TableHead align="right">{t("Line total")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item, index) => (
          <TableRow key={item.id ?? index}>
            <TableCell className="font-medium">{item.itemName || item.description || t("Item")}</TableCell>
            <TableCell numeric>{item.quantityOrdered}</TableCell>
            {received ? <TableCell numeric>{item.quantityReceived ?? 0}</TableCell> : null}
            <TableCell numeric>{money(item.unitPrice)}</TableCell>
            <TableCell numeric>{money(item.lineTotal ?? item.quantityOrdered * item.unitPrice)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
