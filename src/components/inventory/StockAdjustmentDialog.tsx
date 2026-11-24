import { useEffect, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createStockMovement, type InventoryItem } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { t, getLanguage } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import { cn } from "@/lib/utils";
import { Plus, Minus, RotateCcw, X, Check } from "@/components/ui/phosphor-icons";
import {
  getFirstErrorMessage,
  stockAdjustmentSchema,
  type StockAdjustmentInput,
} from "@/lib/validation";

interface StockAdjustmentDialogProps {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  onUpdate: () => void;
}

type FormShape = {
  adjustmentType: "add" | "remove" | "set";
  quantity: string;
  movementType: "in" | "out" | "adjustment" | "return" | "damaged" | "expired";
  batchNumber: string;
  notes: string;
};

const emptyForm: FormShape = {
  adjustmentType: "add",
  quantity: "1",
  movementType: "adjustment",
  batchNumber: "",
  notes: "",
};


const StockAdjustmentDialog = ({
  open,
  onClose,
  item,
  onUpdate,
}: StockAdjustmentDialogProps) => {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Unit tracking (strict): serial/lot detail for tracked items.
  const [serialsText, setSerialsText] = useState("");
  const [lotRows, setLotRows] = useState<Array<{ lotNumber: string; quantity: string; expiryDate: string }>>([]);
  const trackingMode = item?.trackingMode === "serial" || item?.trackingMode === "lot" ? item.trackingMode : null;

  const form = useForm<FormShape, unknown, StockAdjustmentInput>({
    // @hookform/resolvers v3 types the resolver as returning the input shape;
    // at runtime zod returns the parsed output (string -> number). Narrow cast
    // until the resolvers package models transformed values (v5+).
    resolver: zodResolver(stockAdjustmentSchema) as unknown as Resolver<
      FormShape,
      unknown,
      StockAdjustmentInput
    >,
    defaultValues: emptyForm,
    mode: "onSubmit",
  });
  const { watch, setValue, handleSubmit, reset } = form;

  const adjustmentType = watch("adjustmentType");
  const quantity = watch("quantity");
  const movementType = watch("movementType");
  const batchNumber = watch("batchNumber");
  const notes = watch("notes");

  useEffect(() => {
    if (open) {
      reset(emptyForm);
      setSerialsText("");
      setLotRows([]);
    }
  }, [open, reset]);

  // Keep movementType sensible when switching between add/remove/set,
  // since the available options change.
  useEffect(() => {
    if (adjustmentType === "set") {
      setValue("movementType", "adjustment", { shouldValidate: false });
    } else if (adjustmentType === "add") {
      if (!["in", "return", "adjustment"].includes(movementType)) {
        setValue("movementType", "adjustment", { shouldValidate: false });
      }
    } else if (adjustmentType === "remove") {
      if (!["out", "damaged", "expired", "adjustment"].includes(movementType)) {
        setValue("movementType", "adjustment", { shouldValidate: false });
      }
    }
  }, [adjustmentType, movementType, setValue]);

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      reset(emptyForm);
      onClose();
    }
  };

  const onSubmit = async (data: StockAdjustmentInput) => {
    if (!item) return;

    const qty = data.quantity;

    // Calculate actual quantity change
    let actualQuantity = qty;
    let finalMovementType = data.movementType;

    if (data.adjustmentType === "remove") {
      actualQuantity = -qty;
      if (data.movementType === "in") finalMovementType = "out";
    } else if (data.adjustmentType === "set") {
      actualQuantity = qty - item.currentStock;
      finalMovementType = "adjustment";
    }

    // Check for negative stock if not allowed
    if (!item.allowNegativeStock) {
      const newStock = item.currentStock + actualQuantity;
      if (newStock < 0) {
        toast({
          title: t("Couldn't save changes"),
          description: t("This adjustment would result in negative stock"),
          variant: "destructive",
        });
        return;
      }
    }

    setIsSubmitting(true);

    const serials = serialsText
      .split(/[\n,;]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const lots = lotRows
      .filter((r) => r.lotNumber.trim() && Number(r.quantity) > 0)
      .map((r) => ({
        lotNumber: r.lotNumber.trim(),
        quantity: Number(r.quantity),
        expiryDate: r.expiryDate || undefined,
      }));

    try {
      await createStockMovement(item.id, {
        movementType: finalMovementType,
        quantity:
          finalMovementType === "adjustment"
            ? actualQuantity
            : Math.abs(actualQuantity),
        notes: data.notes ?? undefined,
        batchNumber: data.batchNumber ?? undefined,
        serials: trackingMode === "serial" && serials.length ? serials : undefined,
        lots: trackingMode === "lot" && lots.length ? lots : undefined,
      });

      const newStock =
        data.adjustmentType === "set" ? qty : item.currentStock + actualQuantity;

      toast({
        title: t("Changes saved"),
        description: `${t("Stock adjusted successfully")}. ${t("New stock")}: ${newStock} ${formatUnitLabel(item.unit)}`,
      });

      onUpdate();
      handleOpenChange(false);
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to adjust stock"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const onInvalid = (errors: unknown) => {
    toast({
      title: t("Couldn't save changes"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };

  const formatNumber = (num: number) =>
    new Intl.NumberFormat(
      getLanguage() === "el" ? "el-GR" : "en-US",
    ).format(num);

  const calculateNewStock = () => {
    if (!item) return 0;
    const qty = Number.parseFloat(quantity) || 0;
    switch (adjustmentType) {
      case "add":
        return item.currentStock + qty;
      case "remove":
        return item.currentStock - qty;
      case "set":
        return qty;
      default:
        return item.currentStock;
    }
  };

  const newStock = calculateNewStock();
  const isNegative = newStock < 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <FormDialogShell
        module="inventory"
        contentClassName="max-w-xl"
        title={t("Adjust Stock")}
        description={
          item
            ? `${item.name} (${item.sku})`
            : t("Update inventory stock levels")
        }
      >
        {item ? (
          <form onSubmit={handleSubmit(onSubmit, onInvalid)}>
            <div className="space-y-4">
              {/* Current Stock Display */}
              <div className="korvin-dialog-surface p-4 text-center">
                <div className="text-sm text-muted-foreground">
                  {t("Current Stock")}
                </div>
                <div className="text-3xl font-semibold">
                  {formatNumber(item.currentStock)} {formatUnitLabel(item.unit)}
                </div>
                {(item.reservedStock ?? 0) > 0 ? (
                  <div className="text-xs text-muted-foreground mt-1">
                    ({formatNumber(item.reservedStock)} {t("reserved")})
                  </div>
                ) : null}
              </div>

              {/* Adjustment Type */}
              <Field>
                <FieldLabel>
                  {t("Adjustment Type")}
                </FieldLabel>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Button
                    type="button"
                    variant={adjustmentType === "add" ? "default" : "outline"}
                    onClick={() =>
                      setValue("adjustmentType", "add", { shouldValidate: false })
                    }
                    className="flex flex-col items-center gap-1 h-auto py-3"
                  >
                    <Plus className="h-5 w-5" />
                    <span className="text-xs">{t("Add")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant={adjustmentType === "remove" ? "default" : "outline"}
                    onClick={() =>
                      setValue("adjustmentType", "remove", {
                        shouldValidate: false,
                      })
                    }
                    className="flex flex-col items-center gap-1 h-auto py-3"
                  >
                    <Minus className="h-5 w-5" />
                    <span className="text-xs">{t("Remove")}</span>
                  </Button>
                  <Button
                    type="button"
                    variant={adjustmentType === "set" ? "default" : "outline"}
                    onClick={() =>
                      setValue("adjustmentType", "set", {
                        shouldValidate: false,
                      })
                    }
                    className="flex flex-col items-center gap-1 h-auto py-3"
                  >
                    <RotateCcw className="h-5 w-5" />
                    <span className="text-xs">{t("Set To")}</span>
                  </Button>
                </div>
              </Field>

              {/* Quantity */}
              <Field>
                <FieldLabel htmlFor="quantity">
                  {adjustmentType === "set"
                    ? t("New Stock Level")
                    : t("Quantity")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="quantity"
                    type="number"
                    min="0"
                    step="0.01"
                    value={quantity}
                    onChange={(e) =>
                      setValue("quantity", e.target.value, {
                        shouldValidate: false,
                      })
                    }
                    className="text-lg font-medium"
                    required
                  />
                  <span className="korvin-dialog-surface flex items-center px-3 text-sm">
                    {formatUnitLabel(item.unit)}
                  </span>
                </div>
              </Field>

              {/* Reason (only for add/remove) */}
              {adjustmentType !== "set" && (
                <Field>
                  <FieldLabel>{t("Reason")}</FieldLabel>
                  <Select
                    value={movementType}
                    onValueChange={(v) =>
                      setValue("movementType", v as FormShape["movementType"], {
                        shouldValidate: false,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {adjustmentType === "add" ? (
                        <>
                          <SelectItem value="in">{t("Stock In")}</SelectItem>
                          <SelectItem value="return">{t("Return")}</SelectItem>
                          <SelectItem value="adjustment">
                            {t("Adjustment")}
                          </SelectItem>
                        </>
                      ) : (
                        <>
                          <SelectItem value="out">{t("Stock Out")}</SelectItem>
                          <SelectItem value="damaged">{t("Damaged")}</SelectItem>
                          <SelectItem value="expired">{t("Expired")}</SelectItem>
                          <SelectItem value="adjustment">
                            {t("Adjustment")}
                          </SelectItem>
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </Field>
              )}

              {/* Unit tracking (strict): serial/lot detail must match the quantity */}
              {trackingMode === "serial" ? (
                <Field>
                  <FieldLabel htmlFor="adj-serials">
                    {t("Serial numbers")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Textarea
                    id="adj-serials"
                    value={serialsText}
                    onChange={(e) => setSerialsText(e.target.value)}
                    placeholder={t("One serial per line, matching the quantity")}
                    rows={3}
                  />
                </Field>
              ) : null}
              {trackingMode === "lot" ? (
                <div className="space-y-2">
                  <FieldLabel>
                    {t("Lot allocations")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  {lotRows.map((row, index) => (
                    <div key={index} className="grid grid-cols-[1fr_88px_140px_auto] items-center gap-2">
                      <Input
                        value={row.lotNumber}
                        onChange={(e) => setLotRows((cur) => cur.map((r, i) => (i === index ? { ...r, lotNumber: e.target.value } : r)))}
                        placeholder={t("Lot number")}
                        aria-label={t("Lot number")}
                      />
                      <Input
                        type="number"
                        min={0}
                        step="any"
                        value={row.quantity}
                        onChange={(e) => setLotRows((cur) => cur.map((r, i) => (i === index ? { ...r, quantity: e.target.value } : r)))}
                        placeholder={t("Qty")}
                        aria-label={t("Quantity")}
                      />
                      <Input
                        type="date"
                        value={row.expiryDate}
                        onChange={(e) => setLotRows((cur) => cur.map((r, i) => (i === index ? { ...r, expiryDate: e.target.value } : r)))}
                        aria-label={t("Expiry date")}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setLotRows((cur) => cur.filter((_, i) => i !== index))}
                        aria-label={t("Remove line")}
                      >
                        ×
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setLotRows((cur) => [...cur, { lotNumber: "", quantity: "", expiryDate: "" }])}
                  >
                    {t("Add lot")}
                  </Button>
                </div>
              ) : null}

              {/* Batch Number */}
              <Field>
                <FieldLabel htmlFor="batchNumber">
                  {t("Batch/Lot Number")}
                </FieldLabel>
                <Input
                  id="batchNumber"
                  value={batchNumber}
                  onChange={(e) =>
                    setValue("batchNumber", e.target.value, {
                      shouldValidate: false,
                    })
                  }
                  placeholder={t("Optional")}
                />
              </Field>

              {/* Notes */}
              <Field>
                <FieldLabel htmlFor="notes">
                  {t("Notes")}
                </FieldLabel>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) =>
                    setValue("notes", e.target.value, { shouldValidate: false })
                  }
                  placeholder={t("Reason for adjustment...")}
                  rows={2}
                />
              </Field>

              {/* New Stock Preview */}
              <div
                className={cn(
                  "p-4 text-center",
                  isNegative
                    ? "korvin-dialog-status-negative"
                    : "korvin-dialog-status-positive",
                )}
              >
                <div className="text-sm text-muted-foreground">
                  {t("New Stock")}
                </div>
                <div
                  className={`text-2xl font-semibold ${
                    isNegative
                      ? "korvin-dialog-status-negative-text"
                      : "korvin-dialog-status-positive-text"
                  }`}
                >
                  {formatNumber(newStock)} {formatUnitLabel(item.unit)}
                </div>
              </div>
            </div>

            <FormDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                <X />
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  isSubmitting || (isNegative && !item.allowNegativeStock)
                }
              >
                <Check />
                {isSubmitting ? t("Saving...") : t("Adjust Stock")}
              </Button>
            </FormDialogFooter>
          </form>
        ) : null}
      </FormDialogShell>
    </Dialog>
  );
};

export default StockAdjustmentDialog;
