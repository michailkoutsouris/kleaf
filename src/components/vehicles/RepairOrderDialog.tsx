import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Info, Wrench, Receipt, X, Save } from "@/components/ui/phosphor-icons";

import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import CustomerDialog from "@/components/customers/CustomerDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { LineItemSectionShell } from "@/components/ui/line-item-section-shell";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabsTrigger } from "@/components/ui/tabs";
import {
  TabbedFormContent,
  TabbedFormShell,
} from "@/components/ui/tabbed-form-shell";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import {
  createCatalogItem,
  getPersonnel,
  type Customer,
  type Personnel,
} from "@/lib/storage";
import {
  REPAIR_ORDER_STATUS_VALUES,
  repairOrderSchema,
  validateInput,
} from "@/lib/validation";
import { lookupSerial } from "@/lib/tracking-storage";
import { Switch } from "@/components/ui/switch";
import {
  saveRepairOrder,
  type RepairOrderLineType,
  type RepairOrderRecord,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import {
  REPAIR_ORDER_STATUS_LABELS,
  formatVehicleCurrency,
  formatVehicleHeadline,
} from "./vehicle-ui";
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
    () => [
      ...vehicles,
      ...extraVehicles.filter(
        (e) => !vehicles.some((v) => v.publicId === e.publicId),
      ),
    ],
    [vehicles, extraVehicles],
  );
  const allCustomers = useMemo(
    () => [
      ...customers,
      ...extraCustomers.filter((e) => !customers.some((c) => c.id === e.id)),
    ],
    [customers, extraCustomers],
  );
  const allProducts = useMemo(
    () => [
      ...productsServices,
      ...extraProducts.filter(
        (e) => !productsServices.some((p) => p.publicId === e.publicId),
      ),
    ],
    [productsServices, extraProducts],
  );

  const vehicleOptions = useMemo(
    () =>
      allVehicles.map((vehicle) => ({
        value: vehicle.publicId,
        label: formatVehicleHeadline(vehicle) || vehicle.publicId,
        description: [vehicle.licensePlate, vehicle.vin]
          .filter(Boolean)
          .join(" · "),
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
        description: [customer.company_name, customer.phone, customer.email]
          .filter(Boolean)
          .join(" · "),
        keywords: [
          customer.full_name,
          customer.company_name ?? "",
          customer.phone ?? "",
          customer.email ?? "",
        ],
      })),
    [allCustomers],
  );

  const productServiceOptions = useMemo(
    () =>
      allProducts.map((item) => ({
        value: item.publicId,
        label: item.customName,
        description:
          typeof item.defaultPrice === "number"
            ? formatVehicleCurrency(item.defaultPrice, currencyCode)
            : undefined,
        keywords: [item.customName, item.publicId],
      })),
    [allProducts],
  );

  const inventoryOptions = useMemo(
    () =>
      inventoryItems.map((item) => ({
        value: item.publicId ?? item.id ?? "",
        label: item.itemName ?? item.name ?? item.publicId ?? item.id ?? "",
        description:
          typeof item.currentStock === "number"
            ? `${t("Stock")}: ${item.currentStock}`
            : undefined,
        keywords: [item.itemName ?? item.name ?? "", item.publicId ?? item.id ?? ""],
      })),
    [inventoryItems],
  );

  const technicianOptions = useMemo(() => {
    const options = activePersonnel
      .map((person) => person.fullName)
      .filter((name): name is string => Boolean(name.trim()))
      .sort((left, right) => left.localeCompare(right));

    if (
      technicianName &&
      !options.some((name) => name.toLowerCase() === technicianName.toLowerCase())
    ) {
      return [technicianName, ...options];
    }

    return options;
  }, [activePersonnel, technicianName]);

  useEffect(() => {
    if (!open) return;
    if (repairOrder) {
      setVehicleId(repairOrder.vehiclePublicId ?? "");
      setCustomerId(repairOrder.customerPublicId ?? "");
      setStatus(repairOrder.status);
      setOpenedAt(repairOrder.openedAt ?? "");
      setMileageAtService(
        typeof repairOrder.mileageAtService === "number"
          ? String(repairOrder.mileageAtService)
          : "",
      );
      setComplaint(repairOrder.complaint ?? "");
      setDiagnosis(repairOrder.diagnosis ?? "");
      setRecommendation(repairOrder.recommendation ?? "");
      setTechnicianName(repairOrder.technicianName ?? "");
      setSerialNumber(repairOrder.serialNumber ?? "");
      setIsWarrantyWork(Boolean(repairOrder.isWarrantyWork));
      setWarrantyInfo(null);
      setDiscountAmount(
        typeof repairOrder.discountAmount === "number"
          ? String(repairOrder.discountAmount)
          : "0",
      );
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
          people.filter(
            (person) =>
              person.employmentStatus === "active" && person.isActive !== false,
          ),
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
      : inventoryItems.find((item) => (item.publicId ?? item.id) === line.inventoryItemId)?.taxGroupId;
  const automaticTaxGroup = (line: LineFormShape) => lineTaxGroupId(taxSettings, customerTaxGroup, productTaxGroup(line));
  const totals = (() => {
    const amounts = lines.map((line) =>
      Math.max(0, roundMoney(toNumber(line.quantity) * toNumber(line.unitPrice) - toNumber(line.discountAmount))),
    );
    // The order's own discount is spread over the lines before tax, as the server does.
    const shares = spreadDiscount(amounts, toNumber(discountAmount));
    const taxed = lines.map((line, index) =>
      lineTaxes(roundMoney(amounts[index]! - shares[index]!), pricesIncludeTax, line.taxGroupId, customerTaxGroup, productTaxGroup(line)),
    );
    // Totals are the sums of the rounded lines.
    return {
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

  const handleProductServicePick = (
    index: number,
    publicId: string | undefined,
  ) => {
    if (!publicId) {
      updateLine(index, { productServiceId: "" });
      return;
    }
    const found = allProducts.find((ps) => ps.publicId === publicId);
    updateLine(index, {
      productServiceId: publicId,
      inventoryItemId: "",
      description: found?.customName ?? "",
      unitPrice:
        typeof found?.defaultPrice === "number"
          ? String(found.defaultPrice)
          : lines[index].unitPrice,
    });
  };

  const handleInventoryPick = (
    index: number,
    publicId: string | undefined,
  ) => {
    if (!publicId) {
      updateLine(index, { inventoryItemId: "" });
      return;
    }
    const found = inventoryItems.find(
      (it) => (it.publicId ?? it.id) === publicId,
    );
    const itemName = found?.itemName ?? found?.name;
    updateLine(index, {
      inventoryItemId: publicId,
      productServiceId: "",
      description: itemName ?? "",
      unitPrice:
        typeof found?.retailPrice === "number"
          ? String(found.retailPrice)
          : typeof found?.sellingPrice === "number"
            ? String(found.sellingPrice)
          : lines[index].unitPrice,
    });
  };

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!vehicleId) {
      toast({
        title: t("Validation error"),
        description: t("Vehicle is required"),
        variant: "destructive",
      });
      return;
    }
    const items = lines
      .map((line) => ({
        publicId: line.publicId,
        lineType: line.lineType,
        productServiceId:
          line.lineType === "labor" && line.productServiceId
            ? line.productServiceId
            : undefined,
        inventoryItemId:
          line.lineType === "part" && line.inventoryItemId
            ? line.inventoryItemId
            : undefined,
        description: line.description.trim() || undefined,
        quantity: toNumber(line.quantity),
        unitPrice: toNumber(line.unitPrice),
        discountAmount: toNumber(line.discountAmount),
        taxGroupId: line.taxGroupId || undefined,
        notes: line.notes.trim() || undefined,
      }))
      .filter(
        (line) =>
          line.description ||
          line.productServiceId ||
          line.inventoryItemId,
      );

    const validation = validateInput(repairOrderSchema, {
      vehicleId,
      customerId: customerId || null,
      status,
      openedAt: openedAt || undefined,
      mileageAtService: mileageAtService
        ? toNumber(mileageAtService)
        : undefined,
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
      const validatedItems = (validation.data.items ?? []).map(
        (item, index) => ({
          ...item,
          publicId: items[index]?.publicId,
        }),
      );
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
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomerCreated = (created?: Customer) => {
    if (!created) return;
    setExtraCustomers((prev) =>
      prev.some((c) => c.id === created.id) ? prev : [...prev, created],
    );
    setCustomerId(created.id);
  };

  const handleVehicleCreated = (created: VehicleRecord) => {
    setExtraVehicles((prev) =>
      prev.some((v) => v.publicId === created.publicId)
        ? prev
        : [...prev, created],
    );
    setVehicleId(created.publicId);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />
      ),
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
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(saved) => setLocationId(saved.publicId)}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        module="vehicles"
        contentClassName="max-w-4xl"
        title={isEdit ? t("Edit Repair Order") : t("Add Repair Order")}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <TabbedFormShell
            defaultValue="header"
            listClassName="grid w-full flex-shrink-0 grid-cols-1 sm:grid-cols-3"
            triggers={
              <>
                <TabsTrigger value="header">
                  <Info />
                  {t("Header")}
                </TabsTrigger>
                <TabsTrigger value="diagnosis">
                  <Wrench />
                  {t("Diagnosis & Notes")}
                </TabsTrigger>
                <TabsTrigger value="invoicing">
                  <Receipt />
                  {t("Invoicing")} ({lines.length})
                </TabsTrigger>
              </>
            }
          >
            {/* ── Header ─────────────────────────────────────────────── */}
            <TabbedFormContent value="header" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Vehicle")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <EntityPicker
                    options={vehicleOptions}
                    value={vehicleId || undefined}
                    onChange={(next) => setVehicleId(next ?? "")}
                    placeholder={t("Pick a vehicle")}
                    searchPlaceholder={t("Search vehicles")}
                    emptyLabel={t("No vehicles found")}
                    allowClear={false}
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("Customer")}</FieldLabel>
                  <EntityPicker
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
                  <FieldLabel>
                    {t("Status")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Select
                    value={status}
                    onValueChange={(value) =>
                      setStatus(value as RepairOrderRecord["status"])
                    }
                  >
                    <SelectTrigger>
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
                  <FieldLabel>{t("Mileage")}</FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={mileageAtService}
                    onChange={(event) =>
                      setMileageAtService(event.target.value)
                    }
                  />
                </Field>
              </div>
              <LocationSelect
                value={locationId}
                onChange={setLocationId}
                id="repair-order-location"
                showQuickAdd={false}
              />
              <Field>
                <FieldLabel>{t("Technician")}</FieldLabel>
                <Select
                  value={technicianName || NO_TECHNICIAN_VALUE}
                  onValueChange={(value) =>
                    setTechnicianName(
                      value === NO_TECHNICIAN_VALUE ? "" : value,
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select technician")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TECHNICIAN_VALUE}>
                      {t("Not Set")}
                    </SelectItem>
                    {technicianOptions.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {/* Warranty work (Tier 2): serial of the serviced unit + flag.
                  The register lookup prefills the flag when it knows the unit. */}
              <div className="grid gap-4 md:grid-cols-2">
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
                  {warrantyInfo ? (
                    <p className="mt-1 text-xs text-muted-foreground">{warrantyInfo}</p>
                  ) : null}
                </Field>
                <Field className="flex items-center justify-between gap-2 md:self-end md:pb-1">
                  <FieldLabel htmlFor="ro-warranty" className="cursor-pointer">
                    {t("Warranty work")}
                  </FieldLabel>
                  <Switch
                    id="ro-warranty"
                    checked={isWarrantyWork}
                    onCheckedChange={setIsWarrantyWork}
                  />
                </Field>
              </div>
            </TabbedFormContent>

            {/* ── Diagnosis & Notes ──────────────────────────────────── */}
            <TabbedFormContent
              value="diagnosis"
              className="space-y-4 pt-4"
            >
              <Field>
                <FieldLabel>{t("Complaint")}</FieldLabel>
                <Textarea
                  rows={3}
                  value={complaint}
                  onChange={(event) => setComplaint(event.target.value)}
                  maxLength={2000}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Diagnosis")}</FieldLabel>
                <Textarea
                  rows={3}
                  value={diagnosis}
                  onChange={(event) => setDiagnosis(event.target.value)}
                  maxLength={2000}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Recommendation")}</FieldLabel>
                <Textarea
                  rows={3}
                  value={recommendation}
                  onChange={(event) => setRecommendation(event.target.value)}
                  maxLength={2000}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Notes")}</FieldLabel>
                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </TabbedFormContent>

            {/* ── Invoicing ──────────────────────────────────────────── */}
            <TabbedFormContent value="invoicing" className="space-y-4 pt-4">
              <LineItemSectionShell
                title={t("Line items")}
                description={t(
                  "Choose products or services from your catalog. Totals update automatically.",
                )}
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setLines((prev) => [...prev, { ...emptyLine }])
                    }
                  >
                    <Plus className="h-4 w-4" />
                    {t("Add Line")}
                  </Button>
                }
                isEmpty={lines.length === 0}
                emptyState={
                  <div className="rounded-md border border-dashed border-border bg-secondary/25 p-4 text-center text-sm text-muted-foreground">
                    {t("Add Line")}
                  </div>
                }
                summary={
                  <div className="flex flex-col gap-1 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("Discount")}
                      </span>
                      <span className="font-mono tabular-nums">
                        -{formatVehicleCurrency(toNumber(discountAmount), currencyCode)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("Subtotal")}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatVehicleCurrency(totals.subtotal, currencyCode)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">
                        {t("Tax")}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatVehicleCurrency(totals.vat, currencyCode)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-border pt-2 text-base font-semibold">
                      <span>{t("Total Amount")}</span>
                      <span className="font-mono tabular-nums">
                        {formatVehicleCurrency(totals.total, currencyCode)}
                      </span>
                    </div>
                  </div>
                }
              >
                <div className="space-y-3">
                  {lines.map((line, index) => (
                    <div
                      key={index}
                      className="rounded-md border border-border bg-secondary/20 p-3"
                    >
                      <div className="grid gap-3 md:grid-cols-12">
                        <Field className="md:col-span-3">
                          <FieldLabel>{t("Type")}</FieldLabel>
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
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="labor">
                                {t("Labor")}
                              </SelectItem>
                              <SelectItem value="part">
                                {t("Part")}
                              </SelectItem>
                              <SelectItem value="misc">
                                {t("Misc")}
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </Field>

                        {line.lineType === "labor" ? (
                          <Field className="md:col-span-5">
                            <FieldLabel>{t("Service")}</FieldLabel>
                            <EntityPicker
                              options={productServiceOptions}
                              value={line.productServiceId || undefined}
                              onChange={(next) =>
                                handleProductServicePick(index, next)
                              }
                              placeholder={t("Pick a service")}
                              searchPlaceholder={t("Search services")}
                              emptyLabel={t("No matches")}
                              clearLabel={t("Free text")}
                            />
                          </Field>
                        ) : line.lineType === "part" ? (
                          <Field className="md:col-span-5">
                            <FieldLabel>{t("Part")}</FieldLabel>
                            <EntityPicker
                              options={inventoryOptions}
                              value={line.inventoryItemId || undefined}
                              onChange={(next) =>
                                handleInventoryPick(index, next)
                              }
                              placeholder={t("Pick a part")}
                              searchPlaceholder={t("Search parts")}
                              emptyLabel={t("No matches")}
                              clearLabel={t("Free text")}
                            />
                          </Field>
                        ) : (
                          <Field className="md:col-span-5">
                            <FieldLabel>{t("Description")}</FieldLabel>
                            <Input
                              value={line.description}
                              onChange={(event) =>
                                updateLine(index, {
                                  description: event.target.value,
                                })
                              }
                            />
                          </Field>
                        )}

                        <Field className="md:col-span-4">
                          <FieldLabel>{t("Description")}</FieldLabel>
                          <Input
                            value={line.description}
                            onChange={(event) =>
                              updateLine(index, {
                                description: event.target.value,
                              })
                            }
                          />
                        </Field>

                        <Field className="md:col-span-3">
                          <FieldLabel>{t("Quantity")}</FieldLabel>
                          <Input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={line.quantity}
                            onChange={(event) =>
                              updateLine(index, {
                                quantity: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field className="md:col-span-3">
                          <FieldLabel>{t("Unit Price")}</FieldLabel>
                          <MoneyInput
                            currencyCode={currencyCode}
                            min="0"
                            step="0.01"
                            value={line.unitPrice}
                            onChange={(event) =>
                              updateLine(index, {
                                unitPrice: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field className="md:col-span-3">
                          <FieldLabel>{t("Discount")}</FieldLabel>
                          <MoneyInput
                            currencyCode={currencyCode}
                            min="0"
                            step="0.01"
                            value={line.discountAmount}
                            onChange={(event) =>
                              updateLine(index, {
                                discountAmount: event.target.value,
                              })
                            }
                          />
                        </Field>
                        <Field className="md:col-span-3">
                          <FieldLabel htmlFor={`repair-line-tax-group-${index}`}>{t("Tax group")}</FieldLabel>
                          <TaxGroupSelect
                            id={`repair-line-tax-group-${index}`}
                            value={line.taxGroupId}
                            onChange={(taxGroupId) => updateLine(index, { taxGroupId })}
                            inheritLabel={`${t("Automatic")}: ${groupLabel(automaticTaxGroup(line))}`}
                          />
                        </Field>
                      </div>
                      <div className="mt-2 flex items-center justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setLines((prev) =>
                              prev.length === 1
                                ? [{ ...emptyLine }]
                                : prev.filter((_, i) => i !== index),
                            )
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                          {t("Remove")}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </LineItemSectionShell>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Discount")}</FieldLabel>
                  <MoneyInput
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={discountAmount}
                    onChange={(event) =>
                      setDiscountAmount(event.target.value)
                    }
                  />
                </Field>
              </div>
            </TabbedFormContent>
          </TabbedFormShell>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {isEdit ? <Save /> : <Plus />}
              {submitting
                ? t("Saving...")
                : isEdit
                  ? t("Update Repair Order")
                  : t("Add Repair Order")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default RepairOrderDialog;
