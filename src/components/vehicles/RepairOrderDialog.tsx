import { useEffect, useMemo, useState } from "react";
import { PlusIcon, TrashIcon, XIcon, FloppyDiskIcon, SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";

import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import CustomerDialog from "@/components/customers/CustomerDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import InventoryItemDialog from "@/components/inventory/InventoryItemDialog";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DialogSidecarHost, type SidecarAction } from "@/components/ui/dialog-sidecar";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { Field, FieldError, FieldHint, FieldLabel, FieldSection, FieldToggle } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  LineItemActions,
  LineItemFields,
  LineItemFigure,
  LineItemList,
  LineItemRow,
  LineItemTotalRow,
  LineItemTotals,
} from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { createCatalogItem, getPersonnel, type Customer, type InventoryCategory, type InventoryItem, type Personnel } from "@/lib/storage";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { REPAIR_ORDER_STATUS_VALUES, repairOrderSchema, validateInput } from "@/lib/validation";
import { lookupSerial } from "@/lib/tracking-storage";
import { Switch } from "@/components/ui/switch";
import {
  saveRepairOrder,
  type RepairOrderLineType,
  type RepairOrderRecord,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import { ProductPicker } from "@/components/ui/product-picker";
import { REPAIR_ORDER_STATUS_LABELS, formatVehicleCurrency, formatVehicleHeadline } from "./vehicle-ui";
import { businessToday } from "@/lib/formats";
import { lineTaxGroupId, roundMoney, spreadDiscount } from "@/shared/tax-engine";

type ProductServiceOption = {
  publicId: string;
  customName: string;
  defaultPrice?: number;
  taxGroupId?: string | null;
};

type InventoryItemOption = {
  publicId?: string;
  id?: string;
  itemName?: string;
  name?: string;
  retailPrice?: number;
  sellingPrice?: number;
  costPrice?: number;
  currentStock?: number;
  taxGroupId?: string | null;
};

const NO_TECHNICIAN_VALUE = "__none__";

interface RepairOrderDialogProps {
  open: boolean;
  onClose: () => void;
  repairOrder?: RepairOrderRecord;
  vehicles: VehicleRecord[];
  customers: Customer[];
  productsServices: ProductServiceOption[];
  inventoryItems: InventoryItemOption[];
  onSaved?: (order: RepairOrderRecord) => void;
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

const emptyLine: LineFormShape = {
  lineType: "labor",
  productServiceId: "",
  inventoryItemId: "",
  description: "",
  quantity: "1",
  unitPrice: "0",
  discountAmount: "0",
  taxGroupId: "",
  notes: "",
};

/** A part line's fields from its inventory item: name, and the item's retail price if it has one. */
function partPatch(publicId: string, found: InventoryItemOption | undefined, price: string) {
  const unitPrice =
    typeof found?.retailPrice === "number" ? found.retailPrice : typeof found?.sellingPrice === "number" ? found.sellingPrice : undefined;
  return {
    inventoryItemId: publicId,
    productServiceId: "",
    description: found?.itemName ?? found?.name ?? "",
    unitPrice: unitPrice === undefined ? price : String(unitPrice),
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
  vehicles,
  customers,
  productsServices,
  inventoryItems,
  onSaved,
}: RepairOrderDialogProps) => {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const { settings: taxSettings, pricesIncludeTax, groupLabel, lineTaxes } = useTaxSettings();
  const isEdit = Boolean(repairOrder);
  const [submitting, setSubmitting] = useState(false);
  const [vehicleError, setVehicleError] = useState(false);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  // Entities created via sidecar quick-add, merged into the pickers/dropdowns.
  const [extraVehicles, setExtraVehicles] = useState<VehicleRecord[]>([]);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraProducts, setExtraProducts] = useState<ProductServiceOption[]>([]);
  const [status, setStatus] = useState<RepairOrderRecord["status"]>("estimate");
  const [openedAt, setOpenedAt] = useState("");
  const [mileageAtService, setMileageAtService] = useState("");
  const [complaint, setComplaint] = useState("");
  const [diagnosis, setDiagnosis] = useState("");
  const [recommendation, setRecommendation] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [isWarrantyWork, setIsWarrantyWork] = useState(false);
  const [warrantyInfo, setWarrantyInfo] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState("0");
  const [notes, setNotes] = useState("");
  const [locationId, setLocationId] = useState("");
  const [lines, setLines] = useState<LineFormShape[]>([{ ...emptyLine }]);
  const [activePersonnel, setActivePersonnel] = useState<Personnel[]>([]);
  const [extraInventory, setExtraInventory] = useState<InventoryItemOption[]>([]);
  const allInventory = useMemo(
    () => [...inventoryItems, ...extraInventory.filter((extra) => !inventoryItems.some((item) => (item.publicId ?? item.id) === extra.id))],
    [inventoryItems, extraInventory],
  );
  // Categories for the "New inventory item" quick-add.
  const { data: inventoryCategories } = useRpcQuery<InventoryCategory[]>(api.inventory.listInventoryCategories, {}, { enabled: open });

  // Serial-register warranty check: prefills the warranty flag when the unit
  // is known and its warranty is still active.
  const checkWarranty = async () => {
    const serial = serialNumber.trim();
    if (!serial) return;
    try {
      const result = await lookupSerial(serial);
      const match = result.matches[0];
      if (!match) {
        setWarrantyInfo(t("Serial not found in the register"));
        return;
      }
      if (match.warrantyUntil) {
        const active = match.warrantyActive === true;
        setWarrantyInfo(
          `${match.itemName} · ${active ? t("Warranty active until") : t("Warranty expired on")} ${match.warrantyUntil}`,
        );
        setIsWarrantyWork(active);
      } else {
        setWarrantyInfo(`${match.itemName} · ${t("No warranty")}`);
      }
    } catch {
      setWarrantyInfo(null);
    }
  };

  const allVehicles = useMemo(
    () => [...vehicles, ...extraVehicles.filter((e) => !vehicles.some((v) => v.publicId === e.publicId))],
    [vehicles, extraVehicles],
  );
  const allCustomers = useMemo(
    () => [...customers, ...extraCustomers.filter((e) => !customers.some((c) => c.id === e.id))],
    [customers, extraCustomers],
  );
  const allProducts = useMemo(
    () => [
      ...productsServices,
      ...extraProducts.filter((e) => !productsServices.some((p) => p.publicId === e.publicId)),
    ],
    [productsServices, extraProducts],
  );

  const vehicleOptions = useMemo(
    () =>
      allVehicles.map((vehicle) => ({
        value: vehicle.publicId,
        label: formatVehicleHeadline(vehicle) || vehicle.publicId,
        description: [vehicle.licensePlate, vehicle.vin].filter(Boolean).join(" · "),
        keywords: [
          vehicle.make,
          vehicle.model,
          vehicle.licensePlate ?? "",
          vehicle.vin ?? "",
          String(vehicle.year ?? ""),
        ],
      })),
    [allVehicles],
  );

  const customerOptions = useMemo(
    () =>
      allCustomers.map((customer) => ({
        value: customer.id,
        label: customer.full_name,
        description: [customer.company_name, customer.phone, customer.email].filter(Boolean).join(" · "),
        keywords: [customer.full_name, customer.company_name ?? "", customer.phone ?? "", customer.email ?? ""],
      })),
    [allCustomers],
  );

  const serviceItems = useMemo(
    () =>
      allProducts.map((item) => ({
        id: item.publicId,
        name: item.customName,
        details: [typeof item.defaultPrice === "number" && formatVehicleCurrency(item.defaultPrice, currencyCode)],
      })),
    [allProducts, currencyCode],
  );

  const partItems = useMemo(
    () =>
      allInventory.map((item) => {
        const price = item.retailPrice ?? item.sellingPrice;
        return {
          id: item.publicId ?? item.id ?? "",
          name: item.itemName ?? item.name ?? item.publicId ?? item.id ?? "",
          details: [
            typeof item.currentStock === "number" && `${t("Stock")}: ${item.currentStock}`,
            typeof price === "number" && formatVehicleCurrency(price, currencyCode),
          ],
        };
      }),
    [allInventory, currencyCode],
  );

  const technicianOptions = useMemo(() => {
    const options = activePersonnel
      .map((person) => person.fullName)
      .filter((name): name is string => Boolean(name.trim()))
      .sort((left, right) => left.localeCompare(right));

    if (technicianName && !options.some((name) => name.toLowerCase() === technicianName.toLowerCase())) {
      return [technicianName, ...options];
    }

    return options;
  }, [activePersonnel, technicianName]);

  useEffect(() => {
    if (!open) return;
    setVehicleError(false);
    if (repairOrder) {
      setVehicleId(repairOrder.vehiclePublicId ?? "");
      setCustomerId(repairOrder.customerPublicId ?? "");
      setStatus(repairOrder.status);
      setOpenedAt(repairOrder.openedAt ?? "");
      setMileageAtService(typeof repairOrder.mileageAtService === "number" ? String(repairOrder.mileageAtService) : "");
      setComplaint(repairOrder.complaint ?? "");
      setDiagnosis(repairOrder.diagnosis ?? "");
      setRecommendation(repairOrder.recommendation ?? "");
      setTechnicianName(repairOrder.technicianName ?? "");
      setSerialNumber(repairOrder.serialNumber ?? "");
      setIsWarrantyWork(Boolean(repairOrder.isWarrantyWork));
      setWarrantyInfo(null);
      setDiscountAmount(typeof repairOrder.discountAmount === "number" ? String(repairOrder.discountAmount) : "0");
      setNotes(repairOrder.notes ?? "");
      setLocationId(repairOrder.locationId ?? "");
      setLines(
        repairOrder.items.length === 0
          ? [{ ...emptyLine }]
          : repairOrder.items.map((item) => ({
              publicId: item.publicId,
              lineType: item.lineType,
              productServiceId: item.productServicePublicId ?? "",
              inventoryItemId: item.inventoryItemPublicId ?? "",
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
      setStatus("estimate");
      setOpenedAt(businessToday());
      setMileageAtService("");
      setComplaint("");
      setDiagnosis("");
      setRecommendation("");
      setTechnicianName("");
      setSerialNumber("");
      setIsWarrantyWork(false);
      setWarrantyInfo(null);
      setDiscountAmount("0");
      setNotes("");
      setLocationId("");
      setLines([{ ...emptyLine }]);
    }
  }, [open, repairOrder]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    getPersonnel()
      .then((people) => {
        if (cancelled) return;
        setActivePersonnel(
          people.filter((person) => person.employmentStatus === "active" && person.isActive !== false),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setActivePersonnel([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  // Auto-populate customer + mileage from selected vehicle
  useEffect(() => {
    if (!vehicleId || repairOrder) return;
    const vehicle = allVehicles.find((v) => v.publicId === vehicleId);
    if (vehicle?.customerPublicId && !customerId) {
      setCustomerId(vehicle.customerPublicId);
    }
    if (vehicle?.mileage && !mileageAtService) {
      setMileageAtService(String(vehicle.mileage));
    }
  }, [vehicleId, allVehicles, repairOrder, customerId, mileageAtService]);

  // Each line through the tax engine as the local service saves it: its group
  // is the line's, else the customer's, else the catalog item's, else the
  // business default; its price follows the business default basis.
  const customerTaxGroup = allCustomers.find((c) => c.id === customerId)?.tax_group_id;
  const productTaxGroup = (line: LineFormShape) =>
    line.lineType === "labor"
      ? allProducts.find((ps) => ps.publicId === line.productServiceId)?.taxGroupId
      : allInventory.find((item) => (item.publicId ?? item.id) === line.inventoryItemId)?.taxGroupId;
  const automaticTaxGroup = (line: LineFormShape) =>
    lineTaxGroupId(taxSettings, customerTaxGroup, productTaxGroup(line));
  const totals = (() => {
    const amounts = lines.map((line) =>
      Math.max(0, roundMoney(toNumber(line.quantity) * toNumber(line.unitPrice) - toNumber(line.discountAmount))),
    );
    // The order's own discount is spread over the lines before tax, as the server does.
    const shares = spreadDiscount(amounts, toNumber(discountAmount));
    const taxed = lines.map((line, index) =>
      lineTaxes(
        roundMoney(amounts[index]! - shares[index]!),
        pricesIncludeTax,
        line.taxGroupId,
        customerTaxGroup,
        productTaxGroup(line),
      ),
    );
    // Totals are the sums of the rounded lines.
    return {
      // Each line's own figure, before the order's discount.
      lineGross: lines.map(
        (line, index) =>
          lineTaxes(amounts[index]!, pricesIncludeTax, line.taxGroupId, customerTaxGroup, productTaxGroup(line)).gross,
      ),
      subtotal: roundMoney(taxed.reduce((sum, l) => sum + l.net, 0)),
      vat: roundMoney(taxed.reduce((sum, l) => sum + l.tax, 0)),
      total: roundMoney(taxed.reduce((sum, l) => sum + l.gross, 0)),
    };
  })();

  const updateLine = (index: number, patch: Partial<LineFormShape>) => {
    setLines((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], ...patch };
      return next;
    });
  };

  const handleProductServicePick = (index: number, publicId: string | undefined) => {
    if (!publicId) {
      updateLine(index, { productServiceId: "" });
      return;
    }
    const found = allProducts.find((ps) => ps.publicId === publicId);
    updateLine(index, {
      productServiceId: publicId,
      inventoryItemId: "",
      description: found?.customName ?? "",
      unitPrice: typeof found?.defaultPrice === "number" ? String(found.defaultPrice) : lines[index].unitPrice,
    });
  };

  const handleInventoryPick = (index: number, publicId: string | undefined) => {
    if (!publicId) {
      updateLine(index, { inventoryItemId: "" });
      return;
    }
    updateLine(index, partPatch(publicId, allInventory.find((it) => (it.publicId ?? it.id) === publicId), lines[index].unitPrice));
  };

  // A part made from the quick-add fills the first blank line, else a new one.
  const handlePartCreated = (created?: InventoryItem) => {
    if (!created) return;
    setExtraInventory((prev) => (prev.some((item) => item.id === created.id) ? prev : [...prev, created]));
    setLines((prev) => {
      const at = prev.findIndex((line) => !line.inventoryItemId && !line.productServiceId && !line.description.trim());
      const base = at >= 0 ? prev[at] : emptyLine;
      const line = { ...base, lineType: "part" as const, ...partPatch(created.id, created, base.unitPrice) };
      return at >= 0 ? prev.map((existing, i) => (i === at ? line : existing)) : [...prev, line];
    });
  };

  const onSubmit = async () => {
    if (!vehicleId) {
      setVehicleError(true);
      document.getElementById("repair-order-vehicle")?.focus();
      return;
    }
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
      .filter((line) => line.description || line.productServiceId || line.inventoryItemId);

    const validation = validateInput(repairOrderSchema, {
      vehicleId,
      customerId: customerId || null,
      status,
      openedAt: openedAt || undefined,
      mileageAtService: mileageAtService ? toNumber(mileageAtService) : undefined,
      complaint: complaint.trim() || undefined,
      diagnosis: diagnosis.trim() || undefined,
      recommendation: recommendation.trim() || undefined,
      technicianName: technicianName.trim() || undefined,
      discountAmount: toNumber(discountAmount),
      notes: notes.trim() || undefined,
      items,
    });
    if (!validation.success || !validation.data) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    try {
      const validatedItems = (validation.data.items ?? []).map((item, index) => ({
        ...item,
        publicId: items[index]?.publicId,
      }));
      const saved = await saveRepairOrder(
        {
          vehicleId: validation.data.vehicleId,
          customerId: validation.data.customerId ?? null,
          status: validation.data.status,
          openedAt: validation.data.openedAt,
          mileageAtService: validation.data.mileageAtService,
          complaint: validation.data.complaint,
          diagnosis: validation.data.diagnosis,
          recommendation: validation.data.recommendation,
          technicianName: validation.data.technicianName,
          serialNumber: serialNumber.trim() || undefined,
          isWarrantyWork,
          discountAmount: validation.data.discountAmount,
          notes: validation.data.notes,
          locationId: locationId || undefined,
          items: validatedItems as never,
        },
        { id: repairOrder?.publicId },
      );
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("repair-orders")],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomerCreated = (created?: Customer) => {
    if (!created) return;
    setExtraCustomers((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
    setCustomerId(created.id);
  };

  const handleVehicleCreated = (created: VehicleRecord) => {
    setExtraVehicles((prev) => (prev.some((v) => v.publicId === created.publicId) ? prev : [...prev, created]));
    setVehicleId(created.publicId);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />,
    },
    {
      id: "vehicle",
      label: t("New vehicle"),
      icon: OPERATION_MODULE_ICONS.vehicles,
      render: ({ close }) => (
        <VehicleDialog
          open
          onClose={close}
          customers={allCustomers}
          onSaved={(v) => {
            handleVehicleCreated(v);
            close();
          }}
        />
      ),
    },
    {
      id: "catalog",
      label: t("New product / service"),
      icon: OPERATION_MODULE_ICONS["products-services"],
      render: ({ close }) => (
        <CatalogItemDialog
          open
          mode="create"
          manualMode
          onClose={close}
          onSubmit={async (payload) => {
            const created = await createCatalogItem({
              ...payload,
              manualTemplate: payload.manualTemplate,
            });
            setExtraProducts((prev) =>
              prev.some((p) => p.publicId === created.id)
                ? prev
                : [
                    ...prev,
                    {
                      publicId: created.id,
                      customName: created.customName,
                      defaultPrice: created.defaultPrice,
                      taxGroupId: created.taxGroupId,
                    },
                  ],
            );
          }}
        />
      ),
    },
    {
      id: "inventory-item",
      label: t("New inventory item"),
      icon: OPERATION_MODULE_ICONS.inventory,
      render: ({ close }) => (
        <InventoryItemDialog open onClose={close} categories={inventoryCategories ?? []} onUpdate={handlePartCreated} />
      ),
    },
    {
      id: "personnel",
      label: t("New staff member"),
      icon: OPERATION_MODULE_ICONS.personnel,
      render: ({ close }) => (
        <PersonnelDialog
          open
          onClose={close}
          onSaved={(person) => {
            setActivePersonnel((prev) => [...prev, person]);
            setTechnicianName(person.fullName);
          }}
        />
      ),
    },
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => <LocationDialog open onClose={close} onSaved={(saved) => setLocationId(saved.publicId)} />,
    },
  ];

  const removeLine = (index: number) =>
    setLines((prev) => (prev.length === 1 ? [{ ...emptyLine }] : prev.filter((_, i) => i !== index)));

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell contentClassName="max-w-4xl" title={isEdit ? t("Edit Repair Order") : t("Add Repair Order")}>
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the technician). The footer's
            primary button saves; the shell sends Enter to it. */}
        <div>
          <FieldSection title={t("Job")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="repair-order-vehicle">
                  {t("Vehicle")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  id="repair-order-vehicle"
                  invalid={vehicleError}
                  describedBy={vehicleError ? "repair-order-vehicle-error" : undefined}
                  options={vehicleOptions}
                  value={vehicleId || undefined}
                  onChange={(next) => {
                    setVehicleId(next ?? "");
                    setVehicleError(false);
                  }}
                  placeholder={t("Pick a vehicle")}
                  searchPlaceholder={t("Search vehicles")}
                  emptyLabel={t("No vehicles found")}
                  allowClear={false}
                />
                {vehicleError ? (
                  <FieldError id="repair-order-vehicle-error">{t("Vehicle is required")}</FieldError>
                ) : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="repair-order-customer">{t("Customer")}</FieldLabel>
                <EntityPicker
                  id="repair-order-customer"
                  options={customerOptions}
                  value={customerId || undefined}
                  onChange={(next) => setCustomerId(next ?? "")}
                  placeholder={t("Pick a customer")}
                  searchPlaceholder={t("Search customers")}
                  emptyLabel={t("No customers found")}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="repair-order-status">
                  {t("Status")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Select value={status} onValueChange={(value) => setStatus(value as RepairOrderRecord["status"])}>
                  <SelectTrigger id="repair-order-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REPAIR_ORDER_STATUS_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(REPAIR_ORDER_STATUS_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <DatePickerField
                valueType="string"
                label={t("Opened")}
                value={openedAt}
                onChange={setOpenedAt}
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor="repair-order-mileage">{t("Mileage")}</FieldLabel>
                <Input
                  id="repair-order-mileage"
                  type="number"
                  inputMode="numeric"
                  value={mileageAtService}
                  onChange={(event) => setMileageAtService(event.target.value)}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="repair-order-technician">{t("Technician")}</FieldLabel>
                <Select
                  value={technicianName || NO_TECHNICIAN_VALUE}
                  onValueChange={(value) => setTechnicianName(value === NO_TECHNICIAN_VALUE ? "" : value)}
                >
                  <SelectTrigger id="repair-order-technician">
                    <SelectValue placeholder={t("Select technician")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TECHNICIAN_VALUE}>{t("Not Set")}</SelectItem>
                    {technicianOptions.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <LocationSelect
                value={locationId}
                onChange={setLocationId}
                id="repair-order-location"
                showQuickAdd={false}
              />
            </div>
          </FieldSection>

          <FieldSection title={t("Work")}>
            <Field>
              <FieldLabel htmlFor="repair-order-complaint">{t("Complaint")}</FieldLabel>
              <Textarea
                id="repair-order-complaint"
                rows={2}
                value={complaint}
                onChange={(event) => setComplaint(event.target.value)}
                maxLength={2000}
              />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="repair-order-diagnosis">{t("Diagnosis")}</FieldLabel>
                <Textarea
                  id="repair-order-diagnosis"
                  rows={3}
                  value={diagnosis}
                  onChange={(event) => setDiagnosis(event.target.value)}
                  maxLength={2000}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="repair-order-recommendation">{t("Recommendation")}</FieldLabel>
                <Textarea
                  id="repair-order-recommendation"
                  rows={3}
                  value={recommendation}
                  onChange={(event) => setRecommendation(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Items")} stacked>
            <LineItemList>
              {lines.map((line, index) => {
                const moreId = `repair-line-more-${index}`;
                return (
                  <LineItemRow key={index}>
                    <LineItemFields>
                      <div className="grid min-w-0 gap-3 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
                        <Field>
                          <FieldLabel htmlFor={`repair-line-type-${index}`}>{t("Type")}</FieldLabel>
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
                            <SelectTrigger id={`repair-line-type-${index}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="labor">{t("Labor")}</SelectItem>
                              <SelectItem value="part">{t("Part")}</SelectItem>
                              <SelectItem value="misc">{t("Misc")}</SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>
                        {line.lineType === "labor" ? (
                          <Field>
                            <FieldLabel htmlFor={`repair-line-item-${index}`}>{t("Service")}</FieldLabel>
                            <ProductPicker
                              id={`repair-line-item-${index}`}
                              items={serviceItems}
                              value={line.productServiceId || undefined}
                              onChange={(next) => handleProductServicePick(index, next)}
                              placeholder={t("Pick a service")}
                              searchPlaceholder={t("Search services")}
                              emptyLabel={t("No matches")}
                              clearLabel={t("Free text")}
                            />
                          </Field>
                        ) : line.lineType === "part" ? (
                          <Field>
                            <FieldLabel htmlFor={`repair-line-item-${index}`}>{t("Part")}</FieldLabel>
                            <ProductPicker
                              id={`repair-line-item-${index}`}
                              items={partItems}
                              value={line.inventoryItemId || undefined}
                              onChange={(next) => handleInventoryPick(index, next)}
                              placeholder={t("Pick a part")}
                              searchPlaceholder={t("Search parts")}
                              emptyLabel={t("No matches")}
                              clearLabel={t("Free text")}
                            />
                          </Field>
                        ) : (
                          <Field>
                            <FieldLabel htmlFor={`repair-line-item-${index}`}>{t("Description")}</FieldLabel>
                            <Input
                              id={`repair-line-item-${index}`}
                              value={line.description}
                              onChange={(event) => updateLine(index, { description: event.target.value })}
                            />
                          </Field>
                        )}
                      </div>
                      <Field>
                        <FieldLabel htmlFor={`repair-line-quantity-${index}`}>{t("Quantity")}</FieldLabel>
                        <Input
                          id={`repair-line-quantity-${index}`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={line.quantity}
                          onChange={(event) => updateLine(index, { quantity: event.target.value })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`repair-line-price-${index}`}>{t("Unit Price")}</FieldLabel>
                        <MoneyInput
                          id={`repair-line-price-${index}`}
                          currencyCode={currencyCode}
                          min="0"
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(event) => updateLine(index, { unitPrice: event.target.value })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`repair-line-discount-${index}`}>{t("Discount")}</FieldLabel>
                        <MoneyInput
                          id={`repair-line-discount-${index}`}
                          currencyCode={currencyCode}
                          min="0"
                          step="0.01"
                          value={line.discountAmount}
                          onChange={(event) => updateLine(index, { discountAmount: event.target.value })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel className="ml-auto">{t("Line total")}</FieldLabel>
                        <LineItemFigure>
                          {formatVehicleCurrency(totals.lineGross[index] ?? 0, currencyCode)}
                        </LineItemFigure>
                      </Field>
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
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => removeLine(index)}
                          className="kleaf-dialog-danger-action"
                          aria-label={t("Remove line")}
                        >
                          <TrashIcon />
                        </Button>
                      </LineItemActions>
                    </LineItemFields>

                    <CollapsibleRegion open={Boolean(line.showMore)}>
                      <div id={moreId} className="grid gap-3 md:grid-cols-2">
                        {line.lineType !== "misc" ? (
                          <Field>
                            <FieldLabel htmlFor={`repair-line-description-${index}`}>{t("Description")}</FieldLabel>
                            <Input
                              id={`repair-line-description-${index}`}
                              value={line.description}
                              onChange={(event) => updateLine(index, { description: event.target.value })}
                            />
                          </Field>
                        ) : null}
                        <Field>
                          <FieldLabel htmlFor={`repair-line-tax-group-${index}`}>{t("Tax group")}</FieldLabel>
                          <TaxGroupSelect
                            id={`repair-line-tax-group-${index}`}
                            value={line.taxGroupId}
                            onChange={(taxGroupId) => updateLine(index, { taxGroupId })}
                            inheritLabel={`${t("Automatic")}: ${groupLabel(automaticTaxGroup(line))}`}
                          />
                        </Field>
                      </div>
                    </CollapsibleRegion>
                  </LineItemRow>
                );
              })}
            </LineItemList>

            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-wrap items-end gap-3">
                <Button type="button" variant="outline" onClick={() => setLines((prev) => [...prev, { ...emptyLine }])}>
                  <PlusIcon />
                  {t("Add Line")}
                </Button>
                <Field className="w-36">
                  <FieldLabel htmlFor="repair-order-discount">{t("Order discount")}</FieldLabel>
                  <MoneyInput
                    id="repair-order-discount"
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={discountAmount}
                    onChange={(event) => setDiscountAmount(event.target.value)}
                  />
                </Field>
              </div>
              <LineItemTotals>
                {toNumber(discountAmount) ? (
                  <LineItemTotalRow
                    label={t("Discount")}
                    value={`-${formatVehicleCurrency(toNumber(discountAmount), currencyCode)}`}
                  />
                ) : null}
                <LineItemTotalRow label={t("Subtotal")} value={formatVehicleCurrency(totals.subtotal, currencyCode)} />
                <LineItemTotalRow label={t("Tax")} value={formatVehicleCurrency(totals.vat, currencyCode)} />
                <LineItemTotalRow
                  total
                  label={t("Total Amount")}
                  value={formatVehicleCurrency(totals.total, currencyCode)}
                />
              </LineItemTotals>
            </div>
          </FieldSection>

          <FieldSection title={t("Warranty")}>
            <Field>
              <FieldLabel htmlFor="ro-serial">{t("Unit serial number")}</FieldLabel>
              <Input
                id="ro-serial"
                value={serialNumber}
                onChange={(event) => {
                  setSerialNumber(event.target.value);
                  setWarrantyInfo(null);
                }}
                onBlur={() => void checkWarranty()}
                placeholder={t("Optional — checks the serial register")}
              />
              {warrantyInfo ? <FieldHint>{warrantyInfo}</FieldHint> : null}
            </Field>
            <FieldToggle label={t("Warranty work")} htmlFor="ro-warranty">
              <Switch id="ro-warranty" checked={isWarrantyWork} onCheckedChange={setIsWarrantyWork} />
            </FieldToggle>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Textarea
              aria-label={t("Notes")}
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
            />
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void onSubmit()} loading={submitting}>
              {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
              {isEdit ? t("Update Repair Order") : t("Add Repair Order")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default RepairOrderDialog;
