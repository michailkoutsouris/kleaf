import { useEffect, useMemo, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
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
import { Car, Users, Wrench, X, Save, Plus } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { Customer } from "@/lib/storage";
import {
  VEHICLE_FUEL_TYPE_VALUES,
  VEHICLE_OWNERSHIP_VALUES,
  VEHICLE_TRANSMISSION_VALUES,
  validateInput,
  vehicleSchema,
} from "@/lib/validation";
import {
  saveVehicle,
  type VehicleFuelType,
  type VehicleOwnership,
  type VehicleRecord,
  type VehicleTransmission,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import {
  VEHICLE_BODY_TYPE_LABELS,
  VEHICLE_BODY_TYPES,
  VEHICLE_COLORS,
  VEHICLE_DRIVE_TYPE_LABELS,
  VEHICLE_DRIVE_TYPES,
  VEHICLE_MAKES,
  VEHICLE_YEAR_OPTIONS,
  getModelsForMake,
} from "./vehicle-data";
import {
  VEHICLE_FUEL_LABELS,
  VEHICLE_OWNERSHIP_LABELS,
  VEHICLE_TRANSMISSION_LABELS,
} from "./vehicle-ui";

interface VehicleDialogProps {
  open: boolean;
  onClose: () => void;
  vehicle?: VehicleRecord;
  customers: Customer[];
  onSaved?: (vehicle: VehicleRecord) => void;
}

const NONE_SELECT_VALUE = "__none";

// Shared label class so the dialog matches the rest of the app
// (InventoryItemDialog, CustomerSaleDialog, etc.).

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toStringOrEmpty(value: number | undefined | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return String(value);
}

const ColorSwatch = ({ color }: { color: (typeof VEHICLE_COLORS)[number] }) => (
  <span
    aria-hidden="true"
    className="inline-block h-3.5 w-3.5 rounded-full"
    style={{
      background: color.hex,
      border: color.border ? `1px solid ${color.border}` : "1px solid transparent",
    }}
  />
);

const VehicleDialog = ({
  open,
  onClose,
  vehicle,
  customers,
  onSaved,
}: VehicleDialogProps) => {
  const { toast } = useToast();
  const isEdit = Boolean(vehicle);
  const [submitting, setSubmitting] = useState(false);

  const [ownership, setOwnership] = useState<VehicleOwnership>("customer");
  const [customerId, setCustomerId] = useState("");
  // Customers created via the sidecar quick-add, merged into the owner dropdown.
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [vin, setVin] = useState("");
  const [licensePlate, setLicensePlate] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [trim, setTrim] = useState("");
  const [bodyType, setBodyType] = useState("");
  const [fuelType, setFuelType] = useState<VehicleFuelType | "">("");
  const [transmission, setTransmission] =
    useState<VehicleTransmission | "">("");
  const [color, setColor] = useState("");
  const [engineSizeCc, setEngineSizeCc] = useState("");
  const [enginePowerKw, setEnginePowerKw] = useState("");
  const [driveType, setDriveType] = useState("");
  const [mileage, setMileage] = useState("");
  const [firstRegistrationDate, setFirstRegistrationDate] = useState("");
  const [nextServiceDueDate, setNextServiceDueDate] = useState("");
  const [nextServiceDueMileage, setNextServiceDueMileage] = useState("");
  const [motDueDate, setMotDueDate] = useState("");
  const [insuranceExpiryDate, setInsuranceExpiryDate] = useState("");
  const [notes, setNotes] = useState("");
  const [locationId, setLocationId] = useState("");

  const allCustomers = useMemo(
    () => [
      ...customers,
      ...extraCustomers.filter((e) => !customers.some((c) => c.id === e.id)),
    ],
    [customers, extraCustomers],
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

  const makeOptions = useMemo(
    () =>
      VEHICLE_MAKES.map((value) => ({
        value,
        label: value,
        keywords: [value],
      })),
    [],
  );

  const knownModels = useMemo(() => getModelsForMake(make), [make]);
  const isOtherMake = make === "Other";
  const modelOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ value: string; label: string; keywords?: string[] }> = [];
    for (const candidate of knownModels) {
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      list.push({ value: candidate, label: candidate, keywords: [candidate] });
    }
    if (model && !seen.has(model)) {
      list.unshift({
        value: model,
        label: `${model} (${t("Custom")})`,
        keywords: [model],
      });
    }
    return list;
  }, [knownModels, model]);

  const colorOptions = useMemo(
    () =>
      VEHICLE_COLORS.map((entry) => ({
        value: entry.value,
        label: t(entry.label),
        leftAdornment: <ColorSwatch color={entry} />,
        keywords: [entry.label, entry.value],
      })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    if (vehicle) {
      setOwnership(vehicle.ownership);
      setCustomerId(vehicle.customerPublicId ?? "");
      setVin(vehicle.vin ?? "");
      setLicensePlate(vehicle.licensePlate ?? "");
      setMake(vehicle.make);
      setModel(vehicle.model);
      setYear(toStringOrEmpty(vehicle.year));
      setTrim(vehicle.trim ?? "");
      setBodyType(vehicle.bodyType ?? "");
      setFuelType(vehicle.fuelType ?? "");
      setTransmission(vehicle.transmission ?? "");
      setColor(vehicle.color ?? "");
      setEngineSizeCc(toStringOrEmpty(vehicle.engineSizeCc));
      setEnginePowerKw(toStringOrEmpty(vehicle.enginePowerKw));
      setDriveType(vehicle.driveType ?? "");
      setMileage(toStringOrEmpty(vehicle.mileage));
      setFirstRegistrationDate(vehicle.firstRegistrationDate ?? "");
      setNextServiceDueDate(vehicle.nextServiceDueDate ?? "");
      setNextServiceDueMileage(toStringOrEmpty(vehicle.nextServiceDueMileage));
      setMotDueDate(vehicle.motDueDate ?? "");
      setInsuranceExpiryDate(vehicle.insuranceExpiryDate ?? "");
      setNotes(vehicle.notes ?? "");
      setLocationId(vehicle.locationId ?? "");
    } else {
      setOwnership("customer");
      setCustomerId("");
      setVin("");
      setLicensePlate("");
      setMake("");
      setModel("");
      setYear("");
      setTrim("");
      setBodyType("");
      setFuelType("");
      setTransmission("");
      setColor("");
      setEngineSizeCc("");
      setEnginePowerKw("");
      setDriveType("");
      setMileage("");
      setFirstRegistrationDate("");
      setNextServiceDueDate("");
      setNextServiceDueMileage("");
      setMotDueDate("");
      setInsuranceExpiryDate("");
      setNotes("");
      setLocationId("");
    }
  }, [open, vehicle]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const validation = validateInput(vehicleSchema, {
      ownership,
      customerId: ownership === "customer" && customerId ? customerId : null,
      vin: vin.trim() || undefined,
      licensePlate: licensePlate.trim() || undefined,
      make: make.trim(),
      model: model.trim(),
      year: toNumberOrUndefined(year),
      trim: trim.trim() || undefined,
      bodyType: bodyType || undefined,
      fuelType: fuelType || undefined,
      transmission: transmission || undefined,
      color: color || undefined,
      engineSizeCc: toNumberOrUndefined(engineSizeCc),
      enginePowerKw: toNumberOrUndefined(enginePowerKw),
      driveType: driveType || undefined,
      mileage: toNumberOrUndefined(mileage),
      firstRegistrationDate: firstRegistrationDate || undefined,
      nextServiceDueDate: nextServiceDueDate || undefined,
      nextServiceDueMileage: toNumberOrUndefined(nextServiceDueMileage),
      motDueDate: motDueDate || undefined,
      insuranceExpiryDate: insuranceExpiryDate || undefined,
      notes: notes.trim() || undefined,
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
      // Schema-guaranteed shape; zod infers all-optional under non-strict TS.
      const saved = await saveVehicle(
        {
          ...(validation.data as Parameters<typeof saveVehicle>[0]),
          locationId: locationId || undefined,
        },
        {
          id: vehicle?.publicId,
        },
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
    setOwnership("customer");
    setCustomerId(created.id);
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
        contentClassName="max-w-3xl"
        title={isEdit ? t("Edit Vehicle") : t("Add Vehicle")}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <TabbedFormShell
            defaultValue="vehicle"
            listClassName="grid w-full flex-shrink-0 grid-cols-3"
            triggers={
              <>
                <TabsTrigger value="vehicle">
                  <Car />
                  {t("Vehicle")}
                </TabsTrigger>
                <TabsTrigger value="ownership">
                  <Users />
                  {t("Ownership")}
                </TabsTrigger>
                <TabsTrigger value="service">
                  <Wrench />
                  {t("Service Intervals")}
                </TabsTrigger>
              </>
            }
          >
            {/* ── Vehicle (Identity + Specs stacked) ─────────────────── */}
            <TabbedFormContent value="vehicle" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Make")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <EntityPicker
                    options={makeOptions}
                    value={make || undefined}
                    onChange={(next) => {
                      setMake(next ?? "");
                      // Reset model when the make changes — the
                      // previously chosen model may not exist for
                      // the new make.
                      if (next !== make) {
                        setModel("");
                      }
                    }}
                    placeholder={t("Pick a make")}
                    searchPlaceholder={t("Search makes")}
                    emptyLabel={t("No matches")}
                    allowClear={false}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Model")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  {isOtherMake ? (
                    <Input
                      value={model}
                      onChange={(event) => setModel(event.target.value)}
                      placeholder={t("Model")}
                      maxLength={100}
                    />
                  ) : (
                    <EntityPicker
                      options={modelOptions}
                      value={model || undefined}
                      onChange={(next) => setModel(next ?? "")}
                      placeholder={
                        !make
                          ? t("Pick a make first")
                          : t("Pick a model")
                      }
                      searchPlaceholder={t("Search models")}
                      emptyLabel={t("No matches")}
                      disabled={!make}
                      allowClear={false}
                    />
                  )}
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Field>
                  <FieldLabel>{t("Year")}</FieldLabel>
                  <Select
                    value={year || NONE_SELECT_VALUE}
                    onValueChange={(value) =>
                      setYear(value === NONE_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("None")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                      {VEHICLE_YEAR_OPTIONS.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>
                    {t("License Plate")}
                  </FieldLabel>
                  <Input
                    value={licensePlate}
                    onChange={(event) =>
                      setLicensePlate(event.target.value.toUpperCase())
                    }
                    placeholder={t("ABC-1234")}
                    maxLength={15}
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("Color")}</FieldLabel>
                  <EntityPicker
                    options={colorOptions}
                    value={color || undefined}
                    onChange={(next) => setColor(next ?? "")}
                    placeholder={t("Select")}
                    searchPlaceholder={t("Search...")}
                    emptyLabel={t("No matches")}
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel>{t("VIN")}</FieldLabel>
                <Input
                  value={vin}
                  onChange={(event) => setVin(event.target.value.toUpperCase())}
                  placeholder={t("17 characters")}
                  maxLength={17}
                />
              </Field>

              <div className="grid gap-4 md:grid-cols-3">
                <Field>
                  <FieldLabel>
                    {t("Mileage")}
                  </FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={mileage}
                    onChange={(event) => setMileage(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Body Type")}
                  </FieldLabel>
                  <Select
                    value={bodyType || NONE_SELECT_VALUE}
                    onValueChange={(value) =>
                      setBodyType(value === NONE_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("None")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                      {VEHICLE_BODY_TYPES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(VEHICLE_BODY_TYPE_LABELS[value])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>{t("Trim")}</FieldLabel>
                  <Input
                    value={trim}
                    onChange={(event) => setTrim(event.target.value)}
                    placeholder="GT-Line, RS, …"
                    maxLength={100}
                  />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Fuel Type")}
                  </FieldLabel>
                  <Select
                    value={fuelType || NONE_SELECT_VALUE}
                    onValueChange={(value) =>
                      setFuelType(
                        value === NONE_SELECT_VALUE
                          ? ""
                          : (value as VehicleFuelType),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("None")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                      {VEHICLE_FUEL_TYPE_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(VEHICLE_FUEL_LABELS[value])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Transmission")}
                  </FieldLabel>
                  <Select
                    value={transmission || NONE_SELECT_VALUE}
                    onValueChange={(value) =>
                      setTransmission(
                        value === NONE_SELECT_VALUE
                          ? ""
                          : (value as VehicleTransmission),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("None")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                      {VEHICLE_TRANSMISSION_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(VEHICLE_TRANSMISSION_LABELS[value])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-3">
                <Field>
                  <FieldLabel>
                    {t("Engine Size (cc)")}
                  </FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={engineSizeCc}
                    onChange={(event) => setEngineSizeCc(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Engine Power (kW)")}
                  </FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={enginePowerKw}
                    onChange={(event) => setEnginePowerKw(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Drive Type")}
                  </FieldLabel>
                  <Select
                    value={driveType || NONE_SELECT_VALUE}
                    onValueChange={(value) =>
                      setDriveType(value === NONE_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("None")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                      {VEHICLE_DRIVE_TYPES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(VEHICLE_DRIVE_TYPE_LABELS[value])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </TabbedFormContent>

            {/* ── Ownership ────────────────────────────────────────── */}
            <TabbedFormContent value="ownership" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Ownership")}
                  </FieldLabel>
                  <Select
                    value={ownership}
                    onValueChange={(value) =>
                      setOwnership(value as VehicleOwnership)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {VEHICLE_OWNERSHIP_VALUES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {t(VEHICLE_OWNERSHIP_LABELS[value])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>
                    {t("Customer")}
                    {ownership === "customer" ? (
                      <>
                        {" "}
                        <span className="korvin-dialog-required">*</span>
                      </>
                    ) : null}
                  </FieldLabel>
                  <EntityPicker
                    options={customerOptions}
                    value={customerId || undefined}
                    onChange={(next) => setCustomerId(next ?? "")}
                    placeholder={t("Pick a customer")}
                    searchPlaceholder={t("Search customers")}
                    emptyLabel={t("No customers found")}
                    disabled={ownership !== "customer"}
                  />
                </Field>
              </div>
              <LocationSelect
                value={locationId}
                onChange={setLocationId}
                id="vehicle-location"
                showQuickAdd={false}
              />
              <Field>
                <FieldLabel>
                  {t("Notes")}
                </FieldLabel>
                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </TabbedFormContent>

            {/* ── Service Intervals ────────────────────────────────── */}
            <TabbedFormContent value="service" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Mileage")}
                  </FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={mileage}
                    disabled
                    readOnly
                  />
                </Field>
                <DatePickerField
                  valueType="string"
                  label={t("First Registration")}
                  value={firstRegistrationDate}
                  onChange={setFirstRegistrationDate}
                  placeholder={t("Pick a date")}
                />
                <DatePickerField
                  valueType="string"
                  label={t("Next Service Due")}
                  value={nextServiceDueDate}
                  onChange={setNextServiceDueDate}
                  placeholder={t("Pick a date")}
                />
                <Field>
                  <FieldLabel>
                    {t("Next Service Mileage")}
                  </FieldLabel>
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={nextServiceDueMileage}
                    onChange={(event) =>
                      setNextServiceDueMileage(event.target.value)
                    }
                  />
                </Field>
                <DatePickerField
                  valueType="string"
                  label={t("MOT / KTEO Due")}
                  value={motDueDate}
                  onChange={setMotDueDate}
                  placeholder={t("Pick a date")}
                />
                <DatePickerField
                  valueType="string"
                  label={t("Insurance Expiry")}
                  value={insuranceExpiryDate}
                  onChange={setInsuranceExpiryDate}
                  placeholder={t("Pick a date")}
                />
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
                  ? t("Update Vehicle")
                  : t("Add Vehicle")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default VehicleDialog;
