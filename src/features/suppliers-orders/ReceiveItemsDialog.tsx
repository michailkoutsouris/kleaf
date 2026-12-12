import { Fragment, useState, useMemo, useId } from "react";
import { Button } from "@/components/ui/button";
import { Input, NumberInput } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel, FieldToggle, useFormFill } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { Switch } from "@/components/ui/switch";
import { CheckCircleIcon, CheckIcon } from "@/components/ui/phosphor-icons";
import { labelValue, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { parseSerials } from "@/features/inventory/tracking-entry";
import { LotRows, lotsFromRows, type LotDraft } from "@/features/inventory/LotRows";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { receivePurchaseOrder, type PurchaseOrder } from "./purchase-orders-storage";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { maxLengths } from "@/lib/validation";
import { purchaseOrderReceiptSchema } from "./form-schemas";
import { useFormErrors } from "@/hooks/use-form-errors";

import { errorToast } from "@/lib/errors";
import { type TrackingMode } from "@/shared/vocabularies";
import { Code } from "@/components/ui/figure";

const MAX = maxLengths(purchaseOrderReceiptSchema);
const LINE_MAX = maxLengths(purchaseOrderReceiptSchema.shape.items.element);

interface ReceiveItemsDialogProps {
  open: boolean;
  onClose: () => void;
  order: PurchaseOrder | null;
  onSaved?: () => void;
}

interface ReceiveLineItem {
  orderItemId: string;
  itemId: string;
  itemName: string;
  sku?: string;
  quantityOrdered: number;
  quantityReceived: number;
  quantityToReceive: number;
  remaining: number;
  notes: string;
  /** Unit tracking (strict): 'serial' | 'lot' when the inventory item is tracked. */
  trackingMode?: TrackingMode | null;
  /** A serial-tracked line's serials, one per line or comma-separated, parsed on submit. */
  trackingText: string;
  /** A lot-tracked line's lots, each with its expiry date. */
  lots: LotDraft[];
}

const ReceiveItemsDialog = ({
  open,
  onClose,
  order,
  onSaved,
}: ReceiveItemsDialogProps) => {
  const uid = useId();
  // No field here shows a refusal: what the schema refuses is said in a toast.
  const form = useFormErrors();
  const [isLoading, setIsLoading] = useState(false);
  const orderQuery = useRpcQuery(
    api.purchaseOrders.getPurchaseOrder,
    { id: order?.id ?? "" },
    { enabled: open && Boolean(order) },
  );
  const orderData = order ? orderQuery.data : undefined;
  // "loading" until this order's lines are in, so no frame shows another order's lines.
  const loadState = orderQuery.isError ? "failed" : orderData === undefined ? "loading" : "ready";
  const isFetchingOrder = loadState === "loading";
  // A note per line is rare: its fields stay away until asked for.
  const [notesOpen, setNotesOpen] = useState(false);
  const [receiptNotes, setReceiptNotes] = useState("");
  const [items, setItems] = useState<ReceiveLineItem[]>([]);

  // The lines take the order's saved quantities once they arrive.
  useFormFill(open, [order, orderData], () => {
    setNotesOpen(false);
    setReceiptNotes("");
    setItems(
      (orderData?.items ?? []).map((item) => ({
        orderItemId: item.id!,
        itemId: item.itemId,
        itemName: item.itemName || "",
        sku: item.sku,
        quantityOrdered: item.quantityOrdered,
        quantityReceived: item.quantityReceived || 0,
        quantityToReceive: item.quantityOrdered - (item.quantityReceived || 0),
        remaining: item.quantityOrdered - (item.quantityReceived || 0),
        notes: "",
        // Tracked items must receive with serial/lot detail (strict).
        trackingMode: item.trackingMode ?? null,
        trackingText: "",
        lots: [],
      })),
    );
  });

  const handleQuantityChange = (itemId: string, value: number) => {
    setItems(
      items.map((item) => {
        if (item.itemId !== itemId) return item;

        const maxAllowed = item.remaining;
        const safeValue = Math.min(Math.max(0, value), maxAllowed);

        return {
          ...item,
          quantityToReceive: safeValue,
        };
      })
    );
  };

  const handleNotesChange = (itemId: string, notes: string) => {
    setItems(
      items.map((item) => (item.itemId === itemId ? { ...item, notes } : item))
    );
  };

  const handleReceiveAll = () => {
    setItems(
      items.map((item) => ({
        ...item,
        quantityToReceive: item.remaining,
      }))
    );
  };

  const handleClearAll = () => {
    setItems(
      items.map((item) => ({
        ...item,
        quantityToReceive: 0,
      }))
    );
  };

  const totalToReceive = useMemo(() => {
    return items.reduce((sum, item) => sum + item.quantityToReceive, 0);
  }, [items]);

  const itemsWithQuantity = useMemo(() => {
    return items.filter((item) => item.quantityToReceive > 0);
  }, [items]);

  const allItemsFullyReceived = useMemo(() => {
    return loadState === "ready" && items.every((item) => item.remaining === 0);
  }, [items, loadState]);

  const willCompleteOrder = useMemo(() => {
    return items.every(
      (item) =>
        item.quantityReceived + item.quantityToReceive >= item.quantityOrdered
    );
  }, [items]);

  const handleSubmit = async () => {
    if (!order) return;
    const data = form.check(purchaseOrderReceiptSchema, {
      receiptNotes: receiptNotes.trim() || undefined,
      items: itemsWithQuantity.map((item) => ({
        orderItemId: item.orderItemId,
        quantityReceived: item.quantityToReceive,
        notes: item.notes.trim() || undefined,
      })),
    });
    if (!data) return;

    setIsLoading(true);
    try {

      type LineDetail = {
        serials?: string[];
        lots?: ReturnType<typeof lotsFromRows>;
      };
      const detailByOrderItem = new Map<string, LineDetail>(
        itemsWithQuantity.map((line): [string, LineDetail] => {
          if (line.trackingMode === "serial") {
            const serials = parseSerials(line.trackingText);
            return [line.orderItemId, serials.length ? { serials } : {}];
          }
          if (line.trackingMode === "lot") {
            const lots = lotsFromRows(line.lots);
            return [line.orderItemId, lots.length ? { lots } : {}];
          }
          return [line.orderItemId, {}];
        }),
      );
      const receiptItems = data.items.map((entry) => ({
        orderItemId: entry.orderItemId,
        quantityReceived: entry.quantityReceived,
        notes: entry.notes,
        ...(detailByOrderItem.get(entry.orderItemId) ?? {}),
      }));

      const result = await receivePurchaseOrder(
        order.id,
        order.version,
        receiptItems,
        data.receiptNotes,
      );

      toast({
        title: t("Changes saved"),
        description:
          result.orderStatus === "received"
            ? t("All items received. Order completed!")
            : t("Items received successfully"),
            actions: [toastLinks.inventory()],
      });

      onSaved?.();
      onClose();
    } catch (error) {
      errorToast(t("Couldn't save changes"), error);
    } finally {
      setIsLoading(false);
    }
  };

  const serialsLabel = t("Serials (comma-separated)");

  return (
    <FormDialogShell
      open={open}
      onClose={onClose}
      size="3xl"
      title={t("Receive items")}
      description={order ? [order.id, order.supplierName].filter(Boolean).join(" · ") : undefined}
    >
      {isFetchingOrder ? (
        <LinesSkeleton controls count={3} />
      ) : loadState === "failed" ? (
        <ErrorState onRetry={() => void orderQuery.refetch()} />
      ) : allItemsFullyReceived ? (
        <EmptyState
          density="compact"
          icon={<CheckCircleIcon />}
          title={t("All items in this order have been fully received.")}
        />
      ) : (
        <div className="grid gap-4">
          {/* Every line starts at what is still outstanding, so the common
              receipt (everything arrived) is one press of the primary button. */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-control text-muted-foreground" aria-live="polite">
              {t("{{units}} to receive now, on {{lines}} of {{total}} lines", { units: totalToReceive, lines: itemsWithQuantity.length, total: items.length })}
            </p>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="sm" onClick={handleClearAll} disabled={totalToReceive === 0}>
                {t("Clear all")}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleReceiveAll}>
                {t("Receive All Remaining")}
              </Button>
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Item")}</TableHead>
                <TableHead align="right" className="w-20">{t("Ordered")}</TableHead>
                <TableHead align="right" className="w-20">{t("Received")}</TableHead>
                <TableHead align="right" className="w-20">{t("Remaining")}</TableHead>
                <TableHead className="w-28">{t("To Receive")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const detailOpen = Boolean(item.trackingMode) || notesOpen;
                return (
                  <Fragment key={item.itemId}>
                    <TableRow className={detailOpen ? "[&>td]:border-b-0" : undefined}>
                      <TableCell>
                        <span className="flex min-w-0 items-baseline gap-2">
                          <span className="truncate font-medium">{item.itemName}</span>
                          {item.sku ? (
                            <Code className="shrink-0 text-xs text-muted-foreground">{item.sku}</Code>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell numeric>{item.quantityOrdered}</TableCell>
                      <TableCell numeric>{item.quantityReceived}</TableCell>
                      <TableCell numeric>{item.remaining}</TableCell>
                      <TableCell>
                        <NumberInput
                          min="0"
                          max={item.remaining}
                          value={item.quantityToReceive}
                          onChange={(e) => handleQuantityChange(item.itemId, Number(e.target.value))}
                          aria-label={labelValue(t("To Receive"), item.itemName)}
                          disabled={item.remaining === 0}
                        />
                      </TableCell>
                    </TableRow>
                    {detailOpen ? (
                      // A tracked item needs its serials or lots with the receipt; a line's note is asked for.
                      <TableRow>
                        <TableCell colSpan={5} className="pt-0">
                          <div className="grid gap-2 grid-cols-2">
                            {item.trackingMode === "lot" ? (
                              <div className="col-span-2">
                                <LotRows
                                  id={`${uid}-lots-${item.orderItemId}`}
                                  rows={item.lots}
                                  onChange={(lots) => setItems((cur) => cur.map((line) => (line.itemId === item.itemId ? { ...line, lots } : line)))}
                                  newQuantity={String(item.quantityToReceive || "")}
                                  expiry
                                />
                              </div>
                            ) : null}
                            {item.trackingMode === "serial" ? (
                              <Input
                                aria-label={labelValue(serialsLabel, item.itemName)}
                                placeholder={serialsLabel}
                                value={item.trackingText}
                                onChange={(e) =>
                                  setItems((cur) =>
                                    cur.map((line) =>
                                      line.itemId === item.itemId ? { ...line, trackingText: e.target.value } : line,
                                    ),
                                  )
                                }
                              />
                            ) : null}
                            {notesOpen ? (
                              <Input
                                aria-label={labelValue(t("Notes"), item.itemName)}
                                placeholder={t("Notes")}
                                value={item.notes}
                                onChange={(e) => handleNotesChange(item.itemId, e.target.value)}
                                maxLength={LINE_MAX.notes}
                                disabled={item.remaining === 0}
                              />
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>

          <FieldToggle
            htmlFor={`${uid}-receive-line-notes`}
            label={t("Notes per item")}
            description={t("Add a note to single lines of this receipt.")}
          >
            <Switch id={`${uid}-receive-line-notes`} checked={notesOpen} onCheckedChange={setNotesOpen} />
          </FieldToggle>

          <Field>
            <FieldLabel htmlFor={`${uid}-receiptNotes`}>{t("Receipt Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-receiptNotes`}
              value={receiptNotes}
              onChange={(e) => setReceiptNotes(e.target.value)}
              placeholder={t("Notes about this receipt (optional)")}
              maxLength={MAX.receiptNotes}
              rows={2}
            />
          </Field>
        </div>
      )}

      <FormDialogFooter
        // What the order becomes with this receipt, beside the action that makes it so.
        leading={
          loadState === "ready" && !allItemsFullyReceived && totalToReceive > 0 ? (
            <Badge className="mr-auto" tone={willCompleteOrder ? "success" : "neutral"} icon={willCompleteOrder ? CheckCircleIcon : null}>
              {willCompleteOrder ? t("Order Complete") : t("Partial Receipt")}
            </Badge>
          ) : null
        }
        cancel={allItemsFullyReceived ? "Close" : "Cancel"}
        busy={isLoading}
      >
        {!allItemsFullyReceived && (
          <Button type="submit" onClick={handleSubmit} loading={isLoading} disabled={loadState !== "ready" || totalToReceive === 0}>
            <CheckIcon />
            {t("Receive items")}
          </Button>
        )}
      </FormDialogFooter>
    </FormDialogShell>
  );
};

export default ReceiveItemsDialog;
