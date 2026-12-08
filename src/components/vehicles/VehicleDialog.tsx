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
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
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
import { Textarea } from "@/components/ui/textarea";
import { XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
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
import { VehicleColorSwatch } from "./VehicleColorSwatch";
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
  /** A new vehicle's ownership, e.g. the rental fleet when added from a rental. */
  defaultOwnership?: VehicleOwnership;
}

const NONE_SELECT_VALUE = "__none";

type VehicleField = "make" | "model" | "customerId";
const FIELD_IDS: Record<VehicleField, string> = {
  make: "vehicle-make",
  model: "vehicle-model",
  customerId: "vehicle-customer",
};

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toStringOrEmpty(value: number | undefined | null): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  return String(value);
}

const VehicleDialog = ({
  open,
  onClose,
  vehicle,
  customers,
  onSaved,
  defaultOwnership,
}: VehicleDialogProps) => {
  const { toast } = useToast();
  const isEdit = Boolean(vehicle);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<VehicleField, string>>>({});
  const clearError = (field: VehicleField) =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));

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
        leftAdornment: <VehicleColorSwatch color={entry.value} />,
        keywords: [entry.label, entry.value],
      })),
    [],
  );

  useEffect(() => {
    if (!open) return;
    setErrors({});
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
      setOwnership(defaultOwnership ?? "customer");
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
  }, [open, vehicle, defaultOwnership]);

  const onSubmit = async () => {
    const refused: Partial<Record<VehicleField, string>> = {
      make: make.trim() ? undefined : t("Make is required"),
      model: model.trim() ? undefined : t("Model is required"),
      customerId: ownership === "customer" && !customerId ? t("Customer is required") : undefined,
    };
    setErrors(refused);
    const firstInvalid = (Object.keys(FIELD_IDS) as VehicleField[]).find((field) => refused[field]);
    if (firstInvalid) {
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
      return;
    }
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
        actions: [toastLinks.vehicle(saved.publicId)],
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

  const fieldError = (field: VehicleField) =>
    errors[field] ? <FieldError id={`${FIELD_IDS[field]}-error`}>{errors[field]}</FieldError> : null;
  const errorProps = (field: VehicleField) => ({
    invalid: Boolean(errors[field]),
    describedBy: errors[field] ? `${FIELD_IDS[field]}-error` : undefined,
  });

  const optionalSelect = (
    id: string,
    value: string,
    onValueChange: (value: string) => void,
    options: Array<{ value: string; label: string }>,
  ) => (
    <Select value={value || NONE_SELECT_VALUE} onValueChange={(next) => onValueChange(next === NONE_SELECT_VALUE ? "" : next)}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={t("None")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell contentClassName="max-w-3xl" title={isEdit ? t("Edit Vehicle") : t("Add Vehicle")}>
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the location). The footer's primary
            button saves; the shell sends Enter to it. */}
        <div>
          <FieldSection title={t("Vehicle")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={FIELD_IDS.make}>
                  {t("Make")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  id={FIELD_IDS.make}
                  {...errorProps("make")}
                  options={makeOptions}
                  value={make || undefined}
                  onChange={(next) => {
                    setMake(next ?? "");
                    clearError("make");
                    // The model chosen for another make may not exist for this one.
                    if (next !== make) setModel("");
                  }}
                  placeholder={t("Pick a make")}
                  searchPlaceholder={t("Search makes")}
                  emptyLabel={t("No matches")}
                  allowClear={false}
                />
                {fieldError("make")}
              </Field>
              <Field>
                <FieldLabel htmlFor={FIELD_IDS.model}>
                  {t("Model")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                {isOtherMake ? (
                  <Input
                    id={FIELD_IDS.model}
                    value={model}
                    onChange={(event) => {
                      setModel(event.target.value);
                      clearError("model");
                    }}
                    placeholder={t("Model")}
                    maxLength={100}
                    aria-required="true"
                    aria-invalid={errors.model ? true : undefined}
                    aria-describedby={errors.model ? `${FIELD_IDS.model}-error` : undefined}
                  />
                ) : (
                  <EntityPicker
                    id={FIELD_IDS.model}
                    {...errorProps("model")}
                    options={modelOptions}
                    value={model || undefined}
                    onChange={(next) => {
                      setModel(next ?? "");
                      clearError("model");
                    }}
                    placeholder={!make ? t("Pick a make first") : t("Pick a model")}
                    searchPlaceholder={t("Search models")}
                    emptyLabel={t("No matches")}
                    disabled={!make}
                    allowClear={false}
                  />
                )}
                {fieldError("model")}
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="vehicle-plate">{t("License Plate")}</FieldLabel>
                <Input
                  id="vehicle-plate"
                  value={licensePlate}
                  onChange={(event) => setLicensePlate(event.target.value.toUpperCase())}
                  placeholder={t("ABC-1234")}
                  maxLength={15}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-year">{t("Year")}</FieldLabel>
                {optionalSelect(
                  "vehicle-year",
                  year,
                  setYear,
                  VEHICLE_YEAR_OPTIONS.map((option) => ({ value: String(option), label: String(option) })),
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-color">{t("Color")}</FieldLabel>
                <EntityPicker
                  id="vehicle-color"
                  options={colorOptions}
                  value={color || undefined}
                  onChange={(next) => setColor(next ?? "")}
                  placeholder={t("Select")}
                  searchPlaceholder={t("Search...")}
                  emptyLabel={t("No matches")}
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel htmlFor="vehicle-vin">{t("VIN")}</FieldLabel>
                <Input
                  id="vehicle-vin"
                  value={vin}
                  onChange={(event) => setVin(event.target.value.toUpperCase())}
                  placeholder={t("17 characters")}
                  maxLength={17}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-mileage">{t("Mileage")}</FieldLabel>
                <Input
                  id="vehicle-mileage"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={mileage}
                  onChange={(event) => setMileage(event.target.value)}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Owner")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="vehicle-ownership">{t("Ownership")}</FieldLabel>
                <Select
                  value={ownership}
                  onValueChange={(value) => {
                    setOwnership(value as VehicleOwnership);
                    clearError("customerId");
                  }}
                >
                  <SelectTrigger id="vehicle-ownership">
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
              {ownership === "customer" ? (
                <Field>
                  <FieldLabel htmlFor={FIELD_IDS.customerId}>
                    {t("Customer")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <EntityPicker
                    id={FIELD_IDS.customerId}
                    {...errorProps("customerId")}
                    options={customerOptions}
                    value={customerId || undefined}
                    onChange={(next) => {
                      setCustomerId(next ?? "");
                      clearError("customerId");
                    }}
                    placeholder={t("Pick a customer")}
                    searchPlaceholder={t("Search customers")}
                    emptyLabel={t("No customers found")}
                  />
                  {fieldError("customerId")}
                </Field>
              ) : null}
            </div>
            <LocationSelect value={locationId} onChange={setLocationId} id="vehicle-location" showQuickAdd={false} />
          </FieldSection>

          <FieldSection title={t("Specifications")}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="vehicle-fuel">{t("Fuel Type")}</FieldLabel>
                {optionalSelect(
                  "vehicle-fuel",
                  fuelType,
                  (value) => setFuelType(value as VehicleFuelType | ""),
                  VEHICLE_FUEL_TYPE_VALUES.map((value) => ({ value, label: t(VEHICLE_FUEL_LABELS[value]) })),
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-transmission">{t("Transmission")}</FieldLabel>
                {optionalSelect(
                  "vehicle-transmission",
                  transmission,
                  (value) => setTransmission(value as VehicleTransmission | ""),
                  VEHICLE_TRANSMISSION_VALUES.map((value) => ({ value, label: t(VEHICLE_TRANSMISSION_LABELS[value]) })),
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-body">{t("Body Type")}</FieldLabel>
                {optionalSelect(
                  "vehicle-body",
                  bodyType,
                  setBodyType,
                  VEHICLE_BODY_TYPES.map((value) => ({ value, label: t(VEHICLE_BODY_TYPE_LABELS[value]) })),
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-engine-cc">{t("Engine Size (cc)")}</FieldLabel>
                <Input
                  id="vehicle-engine-cc"
                  type="number"
                  inputMode="numeric"
                  value={engineSizeCc}
                  onChange={(event) => setEngineSizeCc(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-engine-kw">{t("Engine Power (kW)")}</FieldLabel>
                <Input
                  id="vehicle-engine-kw"
                  type="number"
                  inputMode="numeric"
                  value={enginePowerKw}
                  onChange={(event) => setEnginePowerKw(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="vehicle-drive">{t("Drive Type")}</FieldLabel>
                {optionalSelect(
                  "vehicle-drive",
                  driveType,
                  setDriveType,
                  VEHICLE_DRIVE_TYPES.map((value) => ({ value, label: t(VEHICLE_DRIVE_TYPE_LABELS[value]) })),
                )}
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="vehicle-trim">{t("Trim")}</FieldLabel>
              <Input
                id="vehicle-trim"
                value={trim}
                onChange={(event) => setTrim(event.target.value)}
                placeholder="GT-Line, RS, …"
                maxLength={100}
              />
            </Field>
          </FieldSection>

          <FieldSection title={t("Service Intervals")}>
            <div className="grid gap-4 md:grid-cols-2">
              <DatePickerField
                valueType="string"
                label={t("Next Service Due")}
                value={nextServiceDueDate}
                onChange={setNextServiceDueDate}
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor="vehicle-next-service-mileage">{t("Next Service Mileage")}</FieldLabel>
                <Input
                  id="vehicle-next-service-mileage"
                  type="number"
                  inputMode="numeric"
                  value={nextServiceDueMileage}
                  onChange={(event) => setNextServiceDueMileage(event.target.value)}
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
              <DatePickerField
                valueType="string"
                label={t("First Registration")}
                value={firstRegistrationDate}
                onChange={setFirstRegistrationDate}
                placeholder={t("Pick a date")}
              />
            </div>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Textarea
              aria-label={t("Notes")}
              rows={3}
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
              {isEdit ? t("Update Vehicle") : t("Add Vehicle")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default VehicleDialog;
