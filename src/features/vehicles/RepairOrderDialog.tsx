import { useEffect, useMemo, useState, useId } from "react";
import { useLineRows } from "@/hooks/use-line-rows";
import { TrashIcon, SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";

import { catalogPickerItem } from "@/features/products-services/catalog-picker";
import { catalogQuickAdd } from "@/features/products-services/catalog-quick-add";
import { useLocationPicker } from "@/features/locations/location-picker";
import { useCustomers } from "@/features/customers/customer-data";
import { useCustomerPicker } from "@/features/customers/customer-picker";
import { useLinePricing } from "@/features/customers/use-line-pricing";
import { useStaffPicker } from "@/features/personnel/staff-picker";
import { useVehiclePicker } from "./vehicle-picker";
import { vehicleClashText } from "./vehicle-clashes";
import { inventoryPickerItem } from "@/features/inventory/inventory-picker";
import { inventoryItemQuickAdd } from "@/features/inventory/inventory-quick-add";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { filesSidecarAction } from "@/components/files/RecordFiles";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import {
  Field,
  FieldHint,
  FieldLabel,
  FieldRow,
  FieldSection,
  FieldToggle,
  FieldWarning,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import {
  DocumentTotals,
  LineItemActions,
  LineItemFields,
  LineItemList,
  LineItemRow,
  LineItemsFooter,
  LineItemTotal,
} from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { labelValue, t } from "@/lib/i18n";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import { maxLengths } from "@/lib/validation";
import { repairOrderSchema } from "./form-schemas";
import { statusesOutOfReach } from "@/shared/vocabulary";
import { acceptanceAfter, DEFAULT_REPAIR_ORDER_STATUS, REPAIR_ORDER_MACHINE, REPAIR_ORDER_STATUSES, type RepairOrderLineType } from "@/shared/vocabularies";
import { lookupSerial } from "@/features/inventory/tracking-storage";
import { formatSerialWarranty, SERIAL_NOT_FOUND } from "@/features/inventory/inventory-ui";
import { Switch } from "@/components/ui/switch";
import {
  saveRepairOrder,
  type RepairOrderRecord,
} from "./vehicles-storage";
import { EntityPicker, useAddedRecords } from "@/components/ui/entity-picker";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { ProductPicker } from "@/components/ui/product-picker";
import { REPAIR_ORDER_STATUS, REPAIR_ORDER_LINE_TYPE } from "./vehicle-ui";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { businessToday, formatDate, formatMoney, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { repairOrderClashes } from "@/shared/double-bookings";
import { lineAmount, lineTaxGroupId, spreadDiscount } from "@/shared/tax-engine";
import { roundMoney, QUANTITY_INPUT } from "@/shared/rounding";
import { useSave } from "@/hooks/use-save";
import { errorToast } from "@/lib/errors";
import { TRACKING_CODE_MAX } from "@/shared/field-limits";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(repairOrderSchema);

interface RepairOrderDialogProps {
  open: boolean;
  onClose: () => void;
  repairOrder?: RepairOrderRecord;
}

type LineFormShape = {
  publicId?: string;
  lineType: RepairOrderLineType;
  productServiceId: string;
  inventoryItemId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** The line's own tax group; "" takes the automatic one. */
  taxGroupId: string;
  notes: string;
  /** The line's rarely changed fields are open (the form only). */
  showMore?: boolean;
};

const emptyLine = (): LineFormShape => ({
  lineType: "labor",
  productServiceId: "",
  inventoryItemId: "",
  description: "",
  quantity: "1",
  unitPrice: "0",
  discountAmount: "0",
  taxGroupId: "",
  notes: "",
});

/** A part line's fields from its inventory item: name, and the item's selling price if it has one. */
function partPatch(publicId: string, found: InventoryItem | undefined, price: string) {
  const unitPrice = found?.sellingPrice;
  return {
    inventoryItemId: publicId,
    productServiceId: "",
    description: found?.name ?? "",
    unitPrice: typeof unitPrice === "number" ? String(unitPrice) : price,
  };
}

function toNumber(value: string): number {
  if (!value.trim()) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const RepairOrderDialog = ({
  open,
  onClose,
  repairOrder,
}: RepairOrderDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const form = useFormErrors<"vehicleId">();
  const { currencyCode } = useBusinessCurrency();
  const orderCurrency = repairOrder?.currency ?? currencyCode;
  const { settings: taxSettings, groupLabel, lineTaxes } = useTaxSettings();
  const isEdit = Boolean(repairOrder);
  const { saving: submitting, save, conflictDialog } = useSave();

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [status, setStatus] = useState<RepairOrderRecord["status"]>(DEFAULT_REPAIR_ORDER_STATUS);
  const [openedAt, setOpenedAt] = useState("");
  const [mileageAtService, setMileageAtService] = useState("");
  const [complaint, setComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [recommendation, setRecommendation] = useState("");
  const [technicianId, setTechnicianId] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [isWarrantyWork, setIsWarrantyWork] = useState(false);
  const [warrantyInfo, setWarrantyInfo] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [locationId, setLocationId] = useState("");
  const lineRows = useLineRows(emptyLine);
  const { rows: lines, update: updateLine, remove: removeLine } = lineRows;
  const { data: inventoryItems } = useRpcQuery(api.inventory.listInventoryItems, {}, { enabled: open });
  const [allInventory, addInventory] = useAddedRecords(inventoryItems, (item) => item.id);
  const { data: catalogItems } = useRpcQuery(api.catalog.listCatalogItems, {}, { enabled: open });
  const [allProducts, addProduct] = useAddedRecords(catalogItems, (item) => item.id);

  // Serial-register warranty check: prefills the warranty flag when the unit
  // is known and its warranty is still active.
  const checkWarranty = async () => {
    const serial = serialNumber.trim();
    if (!serial) return;
    try {
      const result = await lookupSerial(serial);
      const match = result.matches[0];
      if (!match) {
        setWarrantyInfo(t(SERIAL_NOT_FOUND));
        return;
      }
      const warranty = formatSerialWarranty(match);
      setWarrantyInfo(`${match.itemName} · ${warranty ?? t("No warranty")}`);
      if (warranty) setIsWarrantyWork(match.warrantyActive === true);
    } catch (error) {
      setWarrantyInfo(null);
      errorToast(t("Couldn't look up the serial"), error);
    }
  };

  const vehicle = useVehiclePicker({
    value: vehicleId,
    onChange: (next) => {
      setVehicleId(next);
      form.clear("vehicleId");
    },
  });
  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId });
  const { data: customers } = useCustomers();
  const allVehicles = vehicle.records;
  const allCustomers = customer.records;
  const technician = useStaffPicker({ value: technicianId, onChange: setTechnicianId });

  // Not read while it saves: the order just saved would show as a clash with itself.
  const reads = { enabled: open && !submitting };
  const { data: rentals } = useRpcQuery(api.rentalAgreements.listRentalAgreements, {}, reads);
  const { data: orders } = useRpcQuery(api.repairOrders.listRepairOrders, {}, reads);
  const today = businessToday(timeZone);
  const clash = vehicleClashText(
    repairOrderClashes({ publicId: repairOrder?.publicId, vehicleId, status, openedAt }, { rentals: rentals ?? [], orders: orders ?? [] }, today),
    allCustomers,
    today,
  );
  const clashId = `${uid}-repair-order-clash`;

  // With none picked the service takes the vehicle's location.
  const location = useLocationPicker({
    value: locationId,
    onChange: setLocationId,
    inherited: [vehicle.records.find((record) => record.publicId === vehicleId)?.locationId],
  });
  const serviceItems = useMemo(
    () =>
      allProducts.map((item) => catalogPickerItem(item, currencyCode)),
    [allProducts, currencyCode],
  );

  const partItems = useDisplayMemo(
    () =>
      allInventory.map((item) => inventoryPickerItem(item, item.sellingPrice, currencyCode)),
    [allInventory, currencyCode],
  );

  useFormFill(open, [repairOrder], () => {
    form.reset();
    if (repairOrder) {
      setVehicleId(repairOrder.vehicleId ?? "");
      setCustomerId(repairOrder.customerId ?? "");
      setStatus(repairOrder.status);
      setOpenedAt(repairOrder.openedAt ?? "");
      setMileageAtService(typeof repairOrder.mileageAtService === "number" ? String(repairOrder.mileageAtService) : "");
      setComplaint(repairOrder.complaint ?? "");
      setDiagnosis(repairOrder.diagnosis ?? "");
      setRecommendation(repairOrder.recommendation ?? "");
      setTechnicianId(repairOrder.technicianId ?? "");
      setSerialNumber(repairOrder.serialNumber ?? "");
      setIsWarrantyWork(Boolean(repairOrder.isWarrantyWork));
      setWarrantyInfo(null);
      setDiscountAmount(typeof repairOrder.discountAmount === "number" ? String(repairOrder.discountAmount) : "0");
      setNotes(repairOrder.notes ?? "");
      setLocationId(repairOrder.locationId ?? "");
      lineRows.reset(
        repairOrder.items.map((item) => ({
              publicId: item.publicId,
              lineType: item.lineType,
              productServiceId: item.productServiceId ?? "",
              inventoryItemId: item.inventoryItemId ?? "",
              description: item.description ?? "",
              quantity: String(item.quantity ?? 1),
              unitPrice: String(item.unitPrice ?? 0),
              discountAmount: String(item.discountAmount ?? 0),
              taxGroupId: item.taxGroupId ?? "",
              notes: item.notes ?? "",
        })),
      );
    } else {
      setVehicleId("");
      setCustomerId("");
      setStatus(DEFAULT_REPAIR_ORDER_STATUS);
      setOpenedAt(businessToday(timeZone));
      setMileageAtService("");
      setComplaint("");
      setDiagnosis("");
      setRecommendation("");
      setTechnicianId("");
      setSerialNumber("");
      setIsWarrantyWork(false);
      setWarrantyInfo(null);
      setDiscountAmount("0");
      setNotes("");
      setLocationId("");
      lineRows.reset([]);
    }
  });

  useEffect(() => {
    if (!vehicleId || repairOrder) return;
    const vehicle = allVehicles.find((v) => v.publicId === vehicleId);
    if (vehicle?.customerId && !customerId) {
      setCustomerId(vehicle.customerId);
    }
    if (vehicle?.mileage && !mileageAtService) {
      setMileageAtService(String(vehicle.mileage));
    }
  }, [vehicleId, allVehicles, repairOrder, customerId, mileageAtService]);

  // Each line through the tax engine as the local service saves it: its group
  // is the line's, else the customer's, else the catalog/inventory item's, else
  // the business default; catalog labor lines follow the customer's price list
  // (including its tax-inclusive flag).
  const customerTaxGroup = allCustomers.find((c) => c.id === customerId)?.taxGroupId;
  const pricing = useLinePricing({
    open,
    customerId,
    customerTaxGroupId: customerTaxGroup,
    itemTaxGroupId: (id) => allProducts.find((ps) => ps.id === id)?.taxGroupId,
    lines: lines.map((line) => ({
      catalogItemId: line.lineType === "labor" ? line.productServiceId : "",
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountAmount: line.discountAmount,
      taxGroupId: line.taxGroupId,
    })),
    currency: orderCurrency,
  });
  const productTaxGroup = (line: LineFormShape) =>
    line.lineType === "labor"
      ? allProducts.find((ps) => ps.id === line.productServiceId)?.taxGroupId
      : allInventory.find((item) => item.id === line.inventoryItemId)?.taxGroupId;
  const automaticTaxGroup = (line: LineFormShape) =>
    lineTaxGroupId(taxSettings, customerTaxGroup, productTaxGroup(line));
  const totals = (() => {
    const amounts = lines.map((line) =>
      lineAmount(toNumber(line.quantity), toNumber(line.unitPrice), toNumber(line.discountAmount), orderCurrency),
    );
    // The order's own discount is spread over the lines before tax, as the server does.
    const shares = spreadDiscount(amounts, toNumber(discountAmount), orderCurrency);
    const taxed = lines.map((line, index) =>
      lineTaxes(
        roundMoney(amounts[index]! - shares[index]!, orderCurrency),
        pricing.linePricesIncludeTax(index),
        [line.taxGroupId, customerTaxGroup, productTaxGroup(line)],
        orderCurrency,
      ),
    );
    // Totals are the sums of the rounded lines.
    return {
      // Each line's own figure, before the order's discount.
      lineGross: lines.map(
        (line, index) =>
          lineTaxes(
            amounts[index]!,
            pricing.linePricesIncludeTax(index),
            [line.taxGroupId, customerTaxGroup, productTaxGroup(line)],
            orderCurrency,
          ).gross,
      ),
      subtotal: roundMoney(taxed.reduce((sum, l) => sum + l.net, 0), orderCurrency),
      vat: roundMoney(taxed.reduce((sum, l) => sum + l.tax, 0), orderCurrency),
      total: roundMoney(taxed.reduce((sum, l) => sum + l.gross, 0), orderCurrency),
    };
  })();

  // What the customer accepted, unless this save records or forgets it.
  const accepted = repairOrder?.acceptedAt && acceptanceAfter(repairOrder.status, status) === "kept" ? repairOrder : undefined;
  // Until all that decides a line's tax is read, the total has the default tax on it.
  const totalKnown = Boolean(customers && catalogItems && inventoryItems && pricing.ready);
  const aboveAccepted = totalKnown && totals.total > (accepted?.acceptedTotal ?? Infinity);
  const acceptedId = `${uid}-repair-order-accepted`;

  const handleProductServicePick = (index: number, publicId: string | undefined) => {
    if (!publicId) {
      updateLine(index, { productServiceId: "" });
      return;
    }
    const found = allProducts.find((ps) => ps.id === publicId);
    updateLine(index, {
      productServiceId: publicId,
      inventoryItemId: "",
      description: found?.customName ?? "",
      unitPrice: typeof found?.defaultPrice === "number" ? String(found.defaultPrice) : lines[index].unitPrice,
    });
    pricing.customerPrice(publicId, Number(lines[index]?.quantity) || 1, (unitPrice) => updateLine(index, { unitPrice }));
  };

  const handleInventoryPick = (index: number, publicId: string | undefined) => {
    if (!publicId) {
      updateLine(index, { inventoryItemId: "" });
      return;
    }
    updateLine(index, partPatch(publicId, allInventory.find((it) => it.id === publicId), lines[index].unitPrice));
  };

  // A part made from the quick-add fills the first blank line, else a new one.
  const handlePartCreated = (created?: InventoryItem) => {
    if (!created) return;
    addInventory(created);
    lineRows.fill(
      (row) => {
        const base = row ?? emptyLine();
        return { ...base, lineType: "part" as const, ...partPatch(created.id, created, base.unitPrice) };
      },
      (line) => !line.inventoryItemId && !line.productServiceId && !line.description.trim(),
    );
  };

  const onSubmit = async () => {
    const items = lines
      .map((line) => ({
        publicId: line.publicId,
        lineType: line.lineType,
        productServiceId: line.lineType === "labor" && line.productServiceId ? line.productServiceId : undefined,
        inventoryItemId: line.lineType === "part" && line.inventoryItemId ? line.inventoryItemId : undefined,
        description: line.description.trim() || undefined,
        quantity: toNumber(line.quantity),
        unitPrice: toNumber(line.unitPrice),
        discountAmount: toNumber(line.discountAmount),
        taxGroupId: line.taxGroupId || undefined,
        notes: line.notes.trim() || undefined,
      }))
      // A saved line stays even when blank (one an agent added, say): only a new blank line is dropped.
      .filter((line) => line.publicId || line.description || line.productServiceId || line.inventoryItemId);

    const data = form.check(repairOrderSchema, {
      vehicleId,
      customerId: customerId || null,
      status,
      openedAt: openedAt || undefined,
      mileageAtService: mileageAtService ? toNumber(mileageAtService) : undefined,
      complaint: complaint.trim() || undefined,
      diagnosis: diagnosis.trim() || undefined,
      recommendation: recommendation.trim() || undefined,
      discountAmount: toNumber(discountAmount),
      notes: notes.trim() || undefined,
      items,
    });
    if (!data) return;

    const validatedItems = (data.items ?? []).map((item, index) => ({
      ...item,
      id: items[index]?.publicId,
    }));
    await save(
      async (atVersion) => {
        const saved = await saveRepairOrder(
          {
            vehicleId: data.vehicleId,
            customerId: data.customerId ?? null,
            status: data.status,
            openedAt: data.openedAt,
            mileageAtService: data.mileageAtService,
            complaint: data.complaint,
            diagnosis: data.diagnosis,
            recommendation: data.recommendation,
            technicianId: technicianId || undefined,
            serialNumber: serialNumber.trim() || undefined,
            isWarrantyWork,
            discountAmount: data.discountAmount,
            notes: data.notes,
            locationId: locationId || undefined,
            items: validatedItems,
          },
          repairOrder ? (atVersion != null ? { ...repairOrder, version: atVersion } : repairOrder) : undefined,
        );
        recordSavedToast("repair_order", { isNew: !repairOrder, name: saved.publicId });
      },
      {
        silent: true,
        onSaved: onClose,
        onReload: onClose,
      },
    );
  };

  const sidecarActions: SidecarAction[] = [
    ...filesSidecarAction(repairOrder?.publicId),
    customer.quickAdd,
    vehicle.quickAdd,
    catalogQuickAdd(addProduct),
    inventoryItemQuickAdd(handlePartCreated),
    technician.quickAdd,
    location.quickAdd,
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={form.fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="4xl" title={dialogWording("repair_order", !isEdit).title}>
      <div>
        <FieldSection title={t("Job")}>
          <FieldRow>
            <EntityPicker
              {...vehicle.picker}
              id={`${uid}-repair-order-vehicle`}
              name="vehicleId"
              label={t("Vehicle")}
              required
              error={form.errors.vehicleId}
              aria-describedby={clash ? clashId : undefined}
            />
            <EntityPicker {...customer.picker} id={`${uid}-repair-order-customer`} label={t("Customer")} clearable />
          </FieldRow>
          {clash ? <FieldWarning id={clashId} role="status">{clash}</FieldWarning> : null}
          <FieldRow columns={3}>
            <Field>
              <FieldLabel htmlFor={`${uid}-repair-order-status`} required>
                {t("Status")}
              </FieldLabel>
              <Select value={status} onValueChange={(value) => setStatus(value as RepairOrderRecord["status"])}>
                <SelectTrigger id={`${uid}-repair-order-status`} aria-describedby={accepted ? acceptedId : undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Completing and invoicing are their own actions in the repair order list. */}
                  <SelectOptions
                    options={REPAIR_ORDER_STATUS.options(
                      statusesOutOfReach(REPAIR_ORDER_MACHINE, REPAIR_ORDER_STATUSES.values, repairOrder?.status ?? null),
                    )}
                  />
                </SelectContent>
              </Select>
              {accepted ? (
                <div id={acceptedId} className="space-y-1">
                  <FieldHint>
                    {t("Accepted on {{date}} for {{total}}.", {
                      date: formatDate(accepted.acceptedAt, RECORD_DATE),
                      total: formatMoney(accepted.acceptedTotal, orderCurrency),
                    })}
                  </FieldHint>
                  {aboveAccepted ? (
                    <FieldWarning role="status">
                      {t("The order now comes to {{total}}, more than the customer accepted. Once they accept it, save the order as Estimate, then as Approved again.", { total: formatMoney(totals.total, orderCurrency) })}
                    </FieldWarning>
                  ) : null}
                </div>
              ) : null}
            </Field>
            <DatePickerField
              label={t("Opened")}
              value={openedAt}
              onChange={setOpenedAt}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-repair-order-mileage`}>{t("Mileage")}</FieldLabel>
              <NumberInput
                id={`${uid}-repair-order-mileage`}
                inputMode="numeric"
                value={mileageAtService}
                onChange={(event) => setMileageAtService(event.target.value)}
              />
            </Field>
          </FieldRow>
          <FieldRow>
            <EntityPicker
              {...technician.picker}
              placeholder={t("Not set")}
              id={`${uid}-repair-order-technician`}
              label={t("Technician")}
              clearable
              noneLabel={t("Not set")}
            />
            <EntityPicker {...location.picker} id={`${uid}-repair-order-location`} label={t("Location")} required />
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Work")}>
          <Field>
            <FieldLabel htmlFor={`${uid}-repair-order-complaint`}>{t("Complaint")}</FieldLabel>
            <Textarea
              id={`${uid}-repair-order-complaint`}
              rows={2}
              value={complaint}
              onChange={(event) => setComplaint(event.target.value)}
              maxLength={MAX.complaint}
            />
          </Field>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-repair-order-diagnosis`}>{t("Diagnosis")}</FieldLabel>
              <Textarea
                id={`${uid}-repair-order-diagnosis`}
                rows={3}
                value={diagnosis}
                onChange={(event) => setDiagnosis(event.target.value)}
                maxLength={MAX.diagnosis}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-repair-order-recommendation`}>{t("Recommendation")}</FieldLabel>
              <Textarea
                id={`${uid}-repair-order-recommendation`}
                rows={3}
                value={recommendation}
                onChange={(event) => setRecommendation(event.target.value)}
                maxLength={MAX.recommendation}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Items")} stacked>
          <LineItemList>
            {lines.map((line, index) => {
              const moreId = `${uid}-repair-line-more-${line.key}`;
              return (
                <LineItemRow key={line.key}>
                  <LineItemFields>
                    <div className="grid min-w-0 gap-3 grid-cols-[6.5rem_minmax(0,1fr)]">
                      <Field>
                        <FieldLabel htmlFor={`${uid}-repair-line-type-${line.key}`}>{t("Type")}</FieldLabel>
                        <Select
                          value={line.lineType}
                          onValueChange={(value) =>
                            updateLine(index, {
                              lineType: value as RepairOrderLineType,
                              productServiceId: "",
                              inventoryItemId: "",
                            })
                          }
                        >
                          <SelectTrigger id={`${uid}-repair-line-type-${line.key}`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectOptions options={REPAIR_ORDER_LINE_TYPE.options()} />
                          </SelectContent>
                        </Select>
                      </Field>
                      {line.lineType === "labor" ? (
                        <ProductPicker
                          id={`${uid}-repair-line-item-${line.key}`}
                          label={t("Service")}
                          items={serviceItems}
                          value={line.productServiceId}
                          onChange={(next) => handleProductServicePick(index, next)}
                          placeholder={t("Pick a service")}
                          clearable
                          noneLabel={t("Free text")}
                        />
                      ) : line.lineType === "part" ? (
                        <ProductPicker
                          id={`${uid}-repair-line-item-${line.key}`}
                          label={t("Part")}
                          items={partItems}
                          value={line.inventoryItemId}
                          onChange={(next) => handleInventoryPick(index, next)}
                          placeholder={t("Pick a part")}
                          clearable
                          noneLabel={t("Free text")}
                        />
                      ) : (
                        <Field>
                          <FieldLabel htmlFor={`${uid}-repair-line-item-${line.key}`}>{t("Description")}</FieldLabel>
                          <Input
                            id={`${uid}-repair-line-item-${line.key}`}
                            value={line.description}
                            onChange={(event) => updateLine(index, { description: event.target.value })}
                            // A line left blank stays blank; its document words it this way.
                            placeholder={t("Repair work")}
                          />
                        </Field>
                      )}
                    </div>
                    <Field>
                      <FieldLabel htmlFor={`${uid}-repair-line-quantity-${line.key}`}>{t("Quantity")}</FieldLabel>
                      <NumberInput
                        id={`${uid}-repair-line-quantity-${line.key}`}
                        inputMode="decimal"
                        {...QUANTITY_INPUT}
                        value={line.quantity}
                        onChange={(event) => updateLine(index, { quantity: event.target.value })}
                        {...(line.lineType === "labor"
                          ? pricing.quantityPricing(line.productServiceId, (unitPrice) => updateLine(index, { unitPrice }))
                          : {})}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`${uid}-repair-line-price-${line.key}`}>{t("Unit price")}</FieldLabel>
                      <MoneyInput
                        id={`${uid}-repair-line-price-${line.key}`}
                        currencyCode={orderCurrency}
                        value={line.unitPrice}
                        onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`${uid}-repair-line-discount-${line.key}`}>{t("Discount")}</FieldLabel>
                      <MoneyInput
                        id={`${uid}-repair-line-discount-${line.key}`}
                        currencyCode={orderCurrency}
                        value={line.discountAmount}
                        onChange={(event) => updateLine(index, { discountAmount: event.target.value })}
                      />
                    </Field>
                    <LineItemTotal>{formatMoney(totals.lineGross[index] ?? 0, orderCurrency)}</LineItemTotal>
                    <LineItemActions>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("More options")}
                        aria-expanded={Boolean(line.showMore)}
                        aria-controls={moreId}
                        data-state={line.showMore ? "on" : "off"}
                        onClick={() => updateLine(index, { showMore: !line.showMore })}
                      >
                        <SlidersHorizontalIcon />
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="icon-sm"
                        onClick={() => removeLine(index)}
                        aria-label={t("Remove line")}
                      >
                        <TrashIcon />
                      </Button>
                    </LineItemActions>
                  </LineItemFields>

                  <CollapsibleRegion open={Boolean(line.showMore)}>
                    <FieldRow id={moreId}>
                      {line.lineType !== "misc" ? (
                        <Field>
                          <FieldLabel htmlFor={`${uid}-repair-line-description-${line.key}`}>{t("Description")}</FieldLabel>
                          <Input
                            id={`${uid}-repair-line-description-${line.key}`}
                            value={line.description}
                            onChange={(event) => updateLine(index, { description: event.target.value })}
                          />
                        </Field>
                      ) : null}
                      <Field>
                        <FieldLabel htmlFor={`${uid}-repair-line-tax-group-${line.key}`}>{t("Tax group")}</FieldLabel>
                        <TaxGroupPicker
                          id={`${uid}-repair-line-tax-group-${line.key}`}
                          value={line.taxGroupId}
                          onChange={(taxGroupId) => updateLine(index, { taxGroupId })}
                          inheritLabel={labelValue(t("Automatic"), groupLabel(automaticTaxGroup(line)))}
                        />
                      </Field>
                    </FieldRow>
                  </CollapsibleRegion>
                </LineItemRow>
              );
            })}
          </LineItemList>

          <LineItemsFooter
            onAdd={() => lineRows.add()}
            extra={
              <Field className="w-36">
                <FieldLabel htmlFor={`${uid}-repair-order-discount`}>{t("Order discount")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-repair-order-discount`}
                  currencyCode={orderCurrency}
                  value={discountAmount}
                  onChange={(event) => setDiscountAmount(event.target.value)}
                />
              </Field>
            }
          >
            <DocumentTotals
              net={totals.subtotal}
              discount={toNumber(discountAmount)}
              tax={totals.vat}
              total={totals.total}
              currency={orderCurrency}
            />
          </LineItemsFooter>
        </FieldSection>

        <FieldSection title={t("Warranty")}>
          <Field>
            <FieldLabel htmlFor={`${uid}-ro-serial`}>{t("Unit serial number")}</FieldLabel>
            <Input
              id={`${uid}-ro-serial`}
              value={serialNumber}
              onChange={(event) => {
                setSerialNumber(event.target.value);
                setWarrantyInfo(null);
              }}
              onBlur={() => void checkWarranty()}
              placeholder={t("Optional — checks the serial register")}
              maxLength={TRACKING_CODE_MAX}
            />
            {warrantyInfo ? <FieldHint>{warrantyInfo}</FieldHint> : null}
          </Field>
          <FieldToggle label={t("Warranty work")} htmlFor={`${uid}-ro-warranty`}>
            <Switch id={`${uid}-ro-warranty`} checked={isWarrantyWork} onCheckedChange={setIsWarrantyWork} />
          </FieldToggle>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />

        <FormDialogFooter cancel="Cancel" busy={submitting}>
          <SaveButton isNew={!isEdit} onClick={() => void onSubmit()} loading={submitting}>
            {dialogWording("repair_order", !isEdit).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default RepairOrderDialog;
