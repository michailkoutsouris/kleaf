import { useEffect, useState, useId } from "react";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Input, NumberInput } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, FieldRow, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StockFigures } from "./StockFigures";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STOCK_MOVEMENT_TYPE, itemTitle } from "./inventory-ui";
import { createStockMovement, reconcileInventoryStockCount, type InventoryItem } from "./inventory-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { parseSerials } from "./tracking-entry";
import { LotRows, SerialsField, lotsFromRows, type LotDraft } from "./LotRows";
import { formatUnitLabel, formatQuantity } from "@/lib/unit-options";
import { PlusIcon, MinusIcon, ArrowCounterClockwiseIcon, CheckIcon } from "@/components/ui/phosphor-icons";
import { stockAdjustmentSchema } from "./form-schemas";
import { useSave } from "@/hooks/use-save";
import { STOCK_ADJUSTMENT_REASONS, STOCK_MOVEMENT_DIRECTION } from "@/shared/vocabularies";
import { QUANTITY_INPUT } from "@/shared/rounding";

interface StockAdjustmentDialogProps {
  open: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  onSaved?: () => void;
}

type Reason = (typeof STOCK_ADJUSTMENT_REASONS)[number];

// An addition offers the reasons that put stock in, a removal those that take it out; an adjustment is either.
const ADD_REASONS = STOCK_ADJUSTMENT_REASONS.filter((reason) => STOCK_MOVEMENT_DIRECTION[reason] !== "out");
const REMOVE_REASONS = STOCK_ADJUSTMENT_REASONS.filter((reason) => STOCK_MOVEMENT_DIRECTION[reason] !== "in");
const reasonOptions = (reasons: readonly Reason[]) =>
  reasons.map((value) => ({ value, label: STOCK_MOVEMENT_TYPE.label(value) }));

type FormShape = {
  adjustmentType: "add" | "remove" | "set";
  quantity: string;
  movementType: Reason;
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
  onSaved,
}: StockAdjustmentDialogProps) => {
  const uid = useId();
  const { saving: isSubmitting, save, conflictDialog } = useSave();
  const [serialsText, setSerialsText] = useState("");
  const [lotRows, setLotRows] = useState<LotDraft[]>([]);
  const trackingMode = item?.trackingMode === "serial" || item?.trackingMode === "lot" ? item.trackingMode : null;

  const [values, setValues] = useState<FormShape>(emptyForm);
  const form = useFormErrors<keyof FormShape>();
  const setValue = <K extends keyof FormShape>(name: K, value: FormShape[K]) =>
    setValues((current) => ({ ...current, [name]: value }));
  const { adjustmentType, quantity, movementType, batchNumber, notes } = values;

  useFormFill(open, [], () => {
    setValues(emptyForm);
    form.reset();
    setSerialsText("");
    setLotRows([]);
  });

  // Keep movementType sensible when switching between add/remove/set,
  // since the available options change.
  useEffect(() => {
    const allowed: readonly Reason[] = adjustmentType === "add" ? ADD_REASONS : adjustmentType === "remove" ? REMOVE_REASONS : ["adjustment"];
    if (!allowed.includes(movementType)) setValue("movementType", "adjustment");
  }, [adjustmentType, movementType]);

  const submit = async () => {
    // The new stock below is the one negative-stock check: the save waits for a quantity it allows.
    if (!item || refusedNegative) return;
    const data = form.check(stockAdjustmentSchema, values);
    if (!data) return;

    const qty = data.quantity;
    // A count names no serials or lots, so "Set to" on a tracked item stays a movement that names them.
    const asCount = data.adjustmentType === "set" && !trackingMode;
    const delta = data.adjustmentType === "remove" ? -qty : data.adjustmentType === "set" ? qty - item.currentStock : qty;
    const finalMovementType =
      data.adjustmentType === "set" ? "adjustment" : data.adjustmentType === "remove" && data.movementType === "in" ? "out" : data.movementType;

    const serials = parseSerials(serialsText);
    const lots = lotsFromRows(lotRows);
    // A tracked item set to the stock it has moves nothing, as a count that matches, so it can name no units either.
    const unchanged = Boolean(trackingMode) && delta === 0;
    if (unchanged && trackingMode === "serial" && serials.length) {
      form.refuse({ quantity: t("Give {{count}} serial numbers ({{given}} given)", { count: 0, given: serials.length }) });
      return;
    }
    if (unchanged && trackingMode === "lot" && lots.length) {
      form.refuse({ quantity: t("Lot allocations must total {{quantity}} ({{total}} given)", { quantity: 0, total: lots.reduce((sum, lot) => sum + lot.quantity, 0) }) });
      return;
    }

    await save(
      async (atVersion) => {
        const target = atVersion != null ? { ...item, version: atVersion } : item;
        // "Set to" is a count: the service works out the difference from the stock it holds, on the version this
        // dialog opened at, so a move saved meanwhile refuses it instead of being undone.
        const newStock =
          unchanged ? item.currentStock
          : asCount
            ? (await reconcileInventoryStockCount(target, qty, { notes: data.notes ?? undefined })).currentStock
            : (
                await createStockMovement(item.id, {
                  movementType: finalMovementType,
                  quantity: finalMovementType === "adjustment" ? delta : Math.abs(delta),
                  notes: data.notes ?? undefined,
                  batchNumber: data.batchNumber ?? undefined,
                  serials: trackingMode === "serial" && serials.length ? serials : undefined,
                  lots: trackingMode === "lot" && lots.length ? lots : undefined,
                })
              ).stockAfter ?? item.currentStock + delta;

        toast({
          title: t("Changes saved"),
          description: t("Stock adjusted. New stock: {{stock}}", { stock: formatQuantity(newStock, item.unit) }),
          actions: [toastLinks.inventory()],
        });
      },
      {
        silent: true,
        onSaved: () => {
          onSaved?.();
          onClose();
        },
        onReload: onClose,
      },
    );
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
  const quantityError = form.errors.quantity
    ? form.errors.quantity
    : refusedNegative
      ? t("This adjustment would result in negative stock")
      : undefined;

  return (
    <>
    <FormDialogShell fields={form.fields}
      open={open}
      onClose={onClose}
      size="xl"
      title={t("Adjust stock")}
      description={
        item
          ? itemTitle(item)
          : t("Update inventory stock levels")
      }
    >
      {item ? (
        <div>
          <div className="space-y-4">
            {/* Where the stock stands and where this adjustment leaves it. */}
            <StockFigures
              items={[
                {
                  label: t("Current stock"),
                  value: formatQuantity(item.currentStock, item.unit),
                },
                {
                  label: t("New stock"),
                  value: formatQuantity(newStock, item.unit),
                  tone: isNegative ? "danger" : undefined,
                },
              ]}
            />

            <Field>
              <FieldLabel id={`${uid}-adjustment-type-label`}>{t("Adjustment type")}</FieldLabel>
              <SegmentedControl
                ariaLabel={t("Adjustment type")}
                fill
                value={adjustmentType}
                onValueChange={(value) => setValue("adjustmentType", value)}
                items={[
                  { value: "add", label: t("Add"), content: <><PlusIcon />{t("Add")}</> },
                  { value: "remove", label: t("Remove"), content: <><MinusIcon />{t("Remove")}</> },
                  { value: "set", label: t("Set to"), content: <><ArrowCounterClockwiseIcon />{t("Set to")}</> },
                ]}
              />
            </Field>

            <FieldRow>
              <Field name="quantity">
                <FieldLabel htmlFor={`${uid}-quantity`} required>
                  {adjustmentType === "set"
                    ? t("New stock level")
                    : t("Quantity")}
                </FieldLabel>
                <div className="flex items-center gap-2">
                  <NumberInput
                    id={`${uid}-quantity`}
                    {...QUANTITY_INPUT}
                    min={0}
                    value={quantity}
                    onChange={(e) => {
                      setValue("quantity", e.target.value);
                      form.clear("quantity");
                    }}
                    aria-required="true"
                    aria-invalid={quantityError ? true : undefined}
                    aria-describedby={quantityError ? `${uid}-quantity-error` : undefined}
                  />
                  <span className="shrink-0 text-sm text-muted-foreground">
                    {formatUnitLabel(item.unit)}
                  </span>
                </div>
                {quantityError ? <FieldError id={`${uid}-quantity-error`}>{quantityError}</FieldError> : null}
              </Field>

              {adjustmentType !== "set" && (
                <Field>
                  <FieldLabel>{t("Reason")}</FieldLabel>
                  <Select
                    value={movementType}
                    onValueChange={(v) => setValue("movementType", v as Reason)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectOptions options={reasonOptions(adjustmentType === "add" ? ADD_REASONS : REMOVE_REASONS)} />
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </FieldRow>

            {/* Unit tracking (strict): serial/lot detail must match the quantity */}
            {trackingMode === "serial" ? (
              <SerialsField id={`${uid}-adj-serials`} value={serialsText} onChange={setSerialsText} required />
            ) : null}
            {trackingMode === "lot" ? (
              <LotRows id={`${uid}-adj-lots`} rows={lotRows} onChange={setLotRows} expiry required />
            ) : null}

            {/* What is rarely filled in comes last. */}
            <Field>
              <FieldLabel htmlFor={`${uid}-notes`}>
                {t("Notes")}
              </FieldLabel>
              <Textarea
                id={`${uid}-notes`}
                value={notes}
                onChange={(e) => setValue("notes", e.target.value)}
                placeholder={t("Reason for adjustment…")}
                rows={2}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-batchNumber`}>
                {t("Batch/lot number")}
              </FieldLabel>
              <Input
                id={`${uid}-batchNumber`}
                value={batchNumber}
                onChange={(e) => setValue("batchNumber", e.target.value)}
                placeholder={t("Optional")}
              />
            </Field>
          </div>

          <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
            <Button onClick={() => void submit()} type="submit" loading={isSubmitting} disabled={refusedNegative}>
              <CheckIcon />
              {t("Adjust stock")}
            </Button>
          </FormDialogFooter>
        </div>
      ) : null}
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default StockAdjustmentDialog;
