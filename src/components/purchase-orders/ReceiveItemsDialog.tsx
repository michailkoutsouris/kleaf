import { useState, useEffect, useMemo } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { PackageCheck, AlertTriangle, CheckCircle2, Loader2, X, Check } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { measureAsync } from "@/lib/performanceMarks";
import { useToast } from "@/hooks/use-toast";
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
  const [isFetchingOrder, setIsFetchingOrder] = useState(false);
  const [receiptNotes, setReceiptNotes] = useState("");
  const [items, setItems] = useState<ReceiveLineItem[]>([]);

  // Fetch full order details when dialog opens
  useEffect(() => {
    const fetchOrderDetails = async () => {
      if (order?.id && open) {
        setIsFetchingOrder(true);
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
        } catch (error) {
          console.error("Error fetching order details:", error);
          toast({
            title: t("Couldn't load data"),
            description: t("Failed to load order details"),
            variant: "destructive",
          });
        } finally {
          setIsFetchingOrder(false);
        }
      }
    };

    if (open) {
      fetchOrderDetails();
      setReceiptNotes("");
    }
  }, [order, open, toast]);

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
    return items.every((item) => item.remaining === 0);
  }, [items]);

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

  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
    >
      <FormDialogShell
        module="suppliers-orders"
        contentClassName="max-w-3xl"
        title={
          <span className="flex items-center gap-2">
            <PackageCheck className="h-5 w-5" />
            {t("Receive Items")}
          </span>
        }
      >
        {isFetchingOrder ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : allItemsFullyReceived ? (
          <Alert>
            <CheckCircle2 className="h-4 w-4" />
            <AlertDescription>
              {t("All items in this order have been fully received.")}
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-4">
              {/* Quick Actions */}
              <div className="flex gap-2 justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleClearAll}
                >
                  {t("Clear All")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleReceiveAll}
                >
                  {t("Receive All Remaining")}
                </Button>
              </div>

              {/* Items Table */}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Item")}</TableHead>
                    <TableHead className="text-center w-24">
                      {t("Ordered")}
                    </TableHead>
                    <TableHead className="text-center w-24">
                      {t("Received")}
                    </TableHead>
                    <TableHead className="text-center w-24">
                      {t("Remaining")}
                    </TableHead>
                    <TableHead className="w-32">{t("To Receive")}</TableHead>
                    <TableHead className="w-36">{t("Notes")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const progressPercent =
                      item.quantityOrdered > 0
                        ? (item.quantityReceived / item.quantityOrdered) * 100
                        : 0;

                    return (
                      <TableRow key={item.itemId}>
                        <TableCell>
                          <div>
                            <div className="font-medium">{item.itemName}</div>
                            {item.sku && (
                              <div className="text-xs text-muted-foreground">
                                {item.sku}
                              </div>
                            )}
                            <div className="mt-1">
                              <Progress
                                value={progressPercent}
                                className="h-1"
                              />
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-center">
                          {item.quantityOrdered}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge
                            icon={null}
                            variant={
                              item.quantityReceived >= item.quantityOrdered
                                ? "default"
                                : item.quantityReceived > 0
                                  ? "secondary"
                                  : "outline"
                            }
                          >
                            {item.quantityReceived}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          {item.remaining > 0 ? (
                            <Badge icon={null} variant="secondary">
                              {item.remaining}
                            </Badge>
                          ) : (
                            <CheckCircle2 className="mx-auto h-4 w-4" />
                          )}
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            max={item.remaining}
                            value={item.quantityToReceive}
                            onChange={(e) =>
                              handleQuantityChange(
                                item.itemId,
                                Number(e.target.value)
                              )
                            }
                            className="w-24"
                            disabled={item.remaining === 0}
                          />
                        </TableCell>
                        <TableCell>
                          {item.trackingMode ? (
                            <Input
                              placeholder={
                                item.trackingMode === "serial"
                                  ? t("Serials (comma-separated)")
                                  : t("Lots: number x qty, comma-separated")
                              }
                              value={item.trackingText}
                              onChange={(e) =>
                                setItems((cur) =>
                                  cur.map((line) =>
                                    line.itemId === item.itemId
                                      ? { ...line, trackingText: e.target.value }
                                      : line,
                                  ),
                                )
                              }
                              className="mb-1 w-48"
                            />
                          ) : null}
                          <Input
                            placeholder={t("Notes")}
                            value={item.notes}
                            onChange={(e) =>
                              handleNotesChange(item.itemId, e.target.value)
                            }
                            className="w-32"
                            maxLength={500}
                            disabled={item.remaining === 0}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              {/* Receipt Notes */}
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

              {/* Summary */}
              <Card className="korvin-dialog-surface">
                <CardHeader className="py-3">
                  <CardTitle className="text-sm font-heading">
                    {t("Receipt Summary")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="py-2">
                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span>{t("Items to receive")}</span>
                      <span className="font-medium">
                        {itemsWithQuantity.length} {t("items")}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>{t("Total quantity")}</span>
                      <span className="font-medium">{totalToReceive}</span>
                    </div>
                    <Separator />
                    <div className="flex justify-between">
                      <span>{t("After receiving")}</span>
                      {willCompleteOrder ? (
                        <Badge icon={CheckCircle2} variant="default">
                          {t("Order Complete")}
                        </Badge>
                      ) : (
                        <Badge icon={AlertTriangle} variant="secondary">
                          {t("Partial Receipt")}
                        </Badge>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {willCompleteOrder && totalToReceive > 0 && (
                <Alert>
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertDescription>
                    {t(
                      "This receipt will complete the order. All ordered items will be fully received and stock levels will be updated."
                    )}
                  </AlertDescription>
                </Alert>
              )}
          </div>
        )}

        <FormDialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
          >
            <X />
            {t("Cancel")}
          </Button>
          {!allItemsFullyReceived && (
            <Button
              onClick={handleSubmit}
              disabled={isLoading || totalToReceive === 0}
            >
              <Check />
              {isLoading ? t("Processing...") : t("Receive Items")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default ReceiveItemsDialog;
