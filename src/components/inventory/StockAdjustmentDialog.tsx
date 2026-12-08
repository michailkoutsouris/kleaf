import { useEffect, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StockFigures } from "@/components/inventory/StockFigures";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatNumber } from "@/lib/formats";
import { createStockMovement, type InventoryItem } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import { PlusIcon, MinusIcon, ArrowCounterClockwiseIcon, TrashIcon, XIcon, CheckIcon } from "@/components/ui/phosphor-icons";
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
  const { watch, setValue, handleSubmit, reset, clearErrors, formState } = form;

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
        actions: [toastLinks.inventory()],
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

  // A wrong quantity is said under its field; anything else the schema refuses is a toast.
  const onInvalid = (errors: { quantity?: unknown }) => {
    if (errors.quantity) {
      document.getElementById("quantity")?.focus();
      return;
    }
    toast({
      title: t("Couldn't save changes"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };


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
  const refusedNegative = isNegative && !item?.allowNegativeStock;
  const quantityError = formState.errors.quantity?.message
    ? t(String(formState.errors.quantity.message))
    : refusedNegative
      ? t("This adjustment would result in negative stock")
      : undefined;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <FormDialogShell
        contentClassName="max-w-xl"
        title={t("Adjust Stock")}
        description={
          item
            ? `${item.name} (${item.sku})`
            : t("Update inventory stock levels")
        }
      >
        {item ? (
          <form onSubmit={handleSubmit(onSubmit, onInvalid)} noValidate>
            <div className="space-y-4">
              {/* Where the stock stands and where this adjustment leaves it. */}
              <StockFigures
                items={[
                  {
                    label: t("Current Stock"),
                    value: (
                      <>
                        {formatNumber(item.currentStock)} {formatUnitLabel(item.unit)}
                        {(item.reservedStock ?? 0) > 0 ? (
                          <span className="font-body text-xs font-normal text-muted-foreground">
                            {" "}
                            ({formatNumber(item.reservedStock)} {t("reserved")})
                          </span>
                        ) : null}
                      </>
                    ),
                  },
                  {
                    label: t("New Stock"),
                    value: `${formatNumber(newStock)} ${formatUnitLabel(item.unit)}`,
                    tone: isNegative ? "danger" : undefined,
                  },
                ]}
              />

              <Field>
                <FieldLabel id="adjustment-type-label">{t("Adjustment Type")}</FieldLabel>
                <SegmentedControl
                  ariaLabel={t("Adjustment Type")}
                  className="flex w-full"
                  itemClassName="flex-1 text-control"
                  value={adjustmentType}
                  onValueChange={(value) => setValue("adjustmentType", value, { shouldValidate: false })}
                  items={[
                    { value: "add", label: t("Add"), content: <span className="inline-flex items-center gap-1.5"><PlusIcon className="h-4 w-4" />{t("Add")}</span> },
                    { value: "remove", label: t("Remove"), content: <span className="inline-flex items-center gap-1.5"><MinusIcon className="h-4 w-4" />{t("Remove")}</span> },
                    { value: "set", label: t("Set To"), content: <span className="inline-flex items-center gap-1.5"><ArrowCounterClockwiseIcon className="h-4 w-4" />{t("Set To")}</span> },
                  ]}
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="quantity">
                    {adjustmentType === "set"
                      ? t("New Stock Level")
                      : t("Quantity")}{" "}
                    <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      id="quantity"
                      type="number"
                      min="0"
                      step="0.01"
                      value={quantity}
                      onChange={(e) => {
                        setValue("quantity", e.target.value, { shouldValidate: false });
                        clearErrors("quantity");
                      }}
                      aria-required="true"
                      aria-invalid={quantityError ? true : undefined}
                      aria-describedby={quantityError ? "quantity-error" : undefined}
                    />
                    <span className="shrink-0 text-sm text-muted-foreground">
                      {formatUnitLabel(item.unit)}
                    </span>
                  </div>
                  {quantityError ? <FieldError id="quantity-error">{quantityError}</FieldError> : null}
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
              </div>

              {/* Unit tracking (strict): serial/lot detail must match the quantity */}
              {trackingMode === "serial" ? (
                <Field>
                  <FieldLabel htmlFor="adj-serials">
                    {t("Serial numbers")} <span className="kleaf-dialog-required">*</span>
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
                <div className="space-y-2" role="group" aria-labelledby="adj-lots-label">
                  <FieldLabel className="mx-[var(--radius-md)]" id="adj-lots-label">
                    {t("Lot allocations")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  {lotRows.map((row, index) => (
                    <div key={index} className="grid grid-cols-[1fr_88px_160px_auto] items-center gap-2">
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
                      <DatePickerField
                        valueType="string"
                        value={row.expiryDate}
                        onChange={(expiryDate) => setLotRows((cur) => cur.map((r, i) => (i === index ? { ...r, expiryDate } : r)))}
                        aria-label={t("Expiry date")}
                        placeholder={t("Expiry date")}
                        displayFormat={{ dateStyle: "medium" }}
                        // A lot can keep for decades; the shared picker's range stops five years out.
                        calendarProps={{ endMonth: new Date(new Date().getFullYear() + 30, 11) }}
                        clearable
                      />
                      <DataTableIconActionButton
                        type="button"
                        tone="danger"
                        onClick={() => setLotRows((cur) => cur.filter((_, i) => i !== index))}
                        aria-label={t("Remove line")}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </DataTableIconActionButton>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setLotRows((cur) => [...cur, { lotNumber: "", quantity: "", expiryDate: "" }])}
                  >
                    <PlusIcon />
                    {t("Add lot")}
                  </Button>
                </div>
              ) : null}

              {/* What is rarely filled in comes last. */}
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
            </div>

            <FormDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                <XIcon />
                {t("Cancel")}
              </Button>
              <Button type="submit" loading={isSubmitting} disabled={refusedNegative}>
                <CheckIcon />
                {t("Adjust Stock")}
              </Button>
            </FormDialogFooter>
          </form>
        ) : null}
      </FormDialogShell>
    </Dialog>
  );
};

export default StockAdjustmentDialog;
