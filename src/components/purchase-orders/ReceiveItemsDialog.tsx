import { Fragment, useState, useEffect, useMemo } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel, FieldToggle } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { Switch } from "@/components/ui/switch";
import { CheckCircleIcon, XIcon, CheckIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { measureAsync } from "@/lib/performanceMarks";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  getInventoryItemById,
  receivePurchaseOrder,
  getPurchaseOrderById,
  type PurchaseOrder,
} from "@/lib/storage";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { sanitizeText } from "@/lib/sanitize";
import { purchaseOrderReceiptSchema, validateInput } from "@/lib/validation";

interface ReceiveItemsDialogProps {
  open: boolean;
  onClose: () => void;
  order: PurchaseOrder | null;
  onUpdate: () => void;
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
  trackingMode?: "serial" | "lot" | null;
  /** Serial-per-line or "LOT x qty"-per-line free text, parsed on submit. */
  trackingText: string;
}

const ReceiveItemsDialog = ({
  open,
  onClose,
  order,
  onUpdate,
}: ReceiveItemsDialogProps) => {
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  // "loading" until this order's lines are in; it starts there so no frame shows another order's lines.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const isFetchingOrder = loadState === "loading";
  // A note per line is rare: its fields stay away until asked for.
  const [notesOpen, setNotesOpen] = useState(false);
  const [receiptNotes, setReceiptNotes] = useState("");
  const [items, setItems] = useState<ReceiveLineItem[]>([]);

  // Fetch full order details when dialog opens
  useEffect(() => {
    const fetchOrderDetails = async () => {
      if (order?.id && open) {
        setLoadState("loading");
        try {
          const orderData = await getPurchaseOrderById(order.id);
          if (orderData?.items) {
            const lines = await Promise.all(
              orderData.items.map(async (item) => {
                // Tracked items must receive with serial/lot detail (strict).
                const inv = await getInventoryItemById(item.itemId).catch(() => null);
                return {
                  orderItemId: item.id!,
                  itemId: item.itemId,
                  itemName: item.itemName || "",
                  sku: item.sku,
                  quantityOrdered: item.quantityOrdered,
                  quantityReceived: item.quantityReceived || 0,
                  quantityToReceive:
                    item.quantityOrdered - (item.quantityReceived || 0),
                  remaining: item.quantityOrdered - (item.quantityReceived || 0),
                  notes: "",
                  trackingMode:
                    inv?.trackingMode === "serial" || inv?.trackingMode === "lot"
                      ? inv.trackingMode
                      : null,
                  trackingText: "",
                };
              }),
            );
            setItems(lines);
          }
          setLoadState("ready");
        } catch (error) {
          console.error("Error fetching order details:", error);
          toast({
            title: t("Couldn't load data"),
            description: t("Failed to load order details"),
            variant: "destructive",
          });
          setLoadState("failed");
        }
      }
    };

    if (open) {
      // The previous order's lines must not show under this one while it loads.
      setItems([]);
      setNotesOpen(false);
      fetchOrderDetails();
      setReceiptNotes("");
    } else {
      setLoadState("loading");
    }
  }, [order, open, toast, loadAttempt]);

  const handleQuantityChange = (itemId: string, value: number) => {
    setItems(
      items.map((item) => {
        if (item.itemId !== itemId) return item;

        // Ensure value doesn't exceed remaining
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
    if (!order || itemsWithQuantity.length === 0) {
      toast({
        title: t("Validation error"),
        description: t("Please enter quantities to receive"),
        variant: "destructive",
      });
      return;
    }

    setIsLoading(true);
    try {
      const validation = validateInput(purchaseOrderReceiptSchema, {
        receiptNotes: sanitizeText(receiptNotes, 2000) || undefined,
        items: itemsWithQuantity.map((item) => ({
          orderItemId: item.orderItemId,
          quantityReceived: item.quantityToReceive,
          notes: sanitizeText(item.notes, 500) || undefined,
        })),
      });

      if (!validation.success) {
        toast({
          title: t("Validation error"),
          description: validation.error || t("Please review receipt quantities"),
          variant: "destructive",
        });
        return;
      }

      type LineDetail = {
        serials?: string[];
        lots?: Array<{ lotNumber: string; quantity: number }>;
      };
      const detailByOrderItem = new Map<string, LineDetail>(
        itemsWithQuantity.map((line): [string, LineDetail] => {
          if (line.trackingMode === "serial") {
            const serials = line.trackingText.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean);
            return [line.orderItemId, serials.length ? { serials } : {}];
          }
          if (line.trackingMode === "lot") {
            const lots = line.trackingText
              .split(/[\n,;]+/)
              .map((raw) => raw.trim())
              .filter(Boolean)
              .map((raw) => {
                const m = raw.match(/^(.+?)[\s×x]+([\d.,]+)$/i);
                return m
                  ? { lotNumber: m[1].trim(), quantity: Number(m[2].replace(",", ".")) }
                  : { lotNumber: raw, quantity: line.quantityToReceive };
              });
            return [line.orderItemId, lots.length ? { lots } : {}];
          }
          return [line.orderItemId, {}];
        }),
      );
      const receiptItems = validation.data.items.map((entry) => ({
        orderItemId: entry.orderItemId,
        quantityReceived: entry.quantityReceived,
        notes: entry.notes,
        ...(detailByOrderItem.get(entry.orderItemId) ?? {}),
      }));

      const result = await measureAsync("purchase-orders.receive", () =>
        receivePurchaseOrder(
          order.id,
          receiptItems,
          validation.data.receiptNotes,
        ),
      );

      toast({
        title: t("Changes saved"),
        description:
          result.orderStatus === "received"
            ? t("All items received. Order completed!")
            : t("Items received successfully"),
            actions: [toastLinks.inventory()],
      });

      onUpdate();
      onClose();
    } catch (error) {
      console.error("Error receiving items:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to receive items. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const trackingLabel = (mode: "serial" | "lot") =>
    mode === "serial" ? t("Serials (comma-separated)") : t("Lots: number x qty, comma-separated");

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={t("Receive Items")}
        description={order ? [order.id, order.supplierName].filter(Boolean).join(" · ") : undefined}
      >
        {isFetchingOrder ? (
          <SkeletonRegion className="space-y-3 py-2">
            <Skeleton aria-hidden="true" className="h-8" />
            <Skeleton aria-hidden="true" className="h-8" />
            <Skeleton aria-hidden="true" className="h-8" />
          </SkeletonRegion>
        ) : loadState === "failed" ? (
          <DataTableErrorState onRetry={() => setLoadAttempt((attempt) => attempt + 1)} />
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
                {t("{{units}} to receive now, on {{lines}} of {{total}} lines")
                  .replace("{{units}}", String(totalToReceive))
                  .replace("{{lines}}", String(itemsWithQuantity.length))
                  .replace("{{total}}", String(items.length))}
              </p>
              <div className="flex gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={handleClearAll} disabled={totalToReceive === 0}>
                  {t("Clear All")}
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
                  <TableHead className="w-20 text-right">{t("Ordered")}</TableHead>
                  <TableHead className="w-20 text-right">{t("Received")}</TableHead>
                  <TableHead className="w-20 text-right">{t("Remaining")}</TableHead>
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
                              <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.sku}</span>
                            ) : null}
                          </span>
                        </TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.quantityOrdered}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.quantityReceived}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">{item.remaining}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            max={item.remaining}
                            value={item.quantityToReceive}
                            onChange={(e) => handleQuantityChange(item.itemId, Number(e.target.value))}
                            aria-label={`${t("To Receive")}: ${item.itemName}`}
                            disabled={item.remaining === 0}
                          />
                        </TableCell>
                      </TableRow>
                      {detailOpen ? (
                        // A tracked item needs its serials or lots with the receipt; a line's note is asked for.
                        <TableRow>
                          <TableCell colSpan={5} className="pt-0">
                            <div className="grid gap-2 md:grid-cols-2">
                              {item.trackingMode ? (
                                <Input
                                  aria-label={`${trackingLabel(item.trackingMode)}: ${item.itemName}`}
                                  placeholder={trackingLabel(item.trackingMode)}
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
                                  aria-label={`${t("Notes")}: ${item.itemName}`}
                                  placeholder={t("Notes")}
                                  value={item.notes}
                                  onChange={(e) => handleNotesChange(item.itemId, e.target.value)}
                                  maxLength={500}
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
              htmlFor="receive-line-notes"
              label={t("Notes per item")}
              description={t("Add a note to single lines of this receipt.")}
            >
              <Switch id="receive-line-notes" checked={notesOpen} onCheckedChange={setNotesOpen} />
            </FieldToggle>

            <Field>
              <FieldLabel htmlFor="receiptNotes">{t("Receipt Notes")}</FieldLabel>
              <Textarea
                id="receiptNotes"
                value={receiptNotes}
                onChange={(e) => setReceiptNotes(e.target.value)}
                placeholder={t("Notes about this receipt (optional)")}
                maxLength={2000}
                rows={2}
              />
            </Field>
          </div>
        )}

        <FormDialogFooter>
          {/* What the order becomes with this receipt, beside the action that makes it so. */}
          {loadState === "ready" && !allItemsFullyReceived && totalToReceive > 0 ? (
            <Badge className="mr-auto" variant={willCompleteOrder ? "success" : "secondary"} icon={willCompleteOrder ? CheckCircleIcon : null}>
              {willCompleteOrder ? t("Order Complete") : t("Partial Receipt")}
            </Badge>
          ) : null}
          <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
            <XIcon />
            {allItemsFullyReceived ? t("Close") : t("Cancel")}
          </Button>
          {!allItemsFullyReceived && (
            <Button type="button" onClick={handleSubmit} loading={isLoading} disabled={loadState !== "ready" || totalToReceive === 0}>
              <CheckIcon />
              {t("Receive Items")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default ReceiveItemsDialog;
