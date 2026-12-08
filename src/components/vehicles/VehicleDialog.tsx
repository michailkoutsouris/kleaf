import { useMemo, useState, useId } from "react";

import { useCustomerPicker } from "@/components/customers/customer-picker";
import { useLocationPicker } from "@/components/locations/location-picker";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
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
import { EntityPicker } from "@/components/ui/entity-picker";
import { ColorDot } from "@/components/ui/color-dot";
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
  /** The customers to pick an owner from; the picker loads them itself when left out. */
  customers?: Customer[];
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
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const isEdit = Boolean(vehicle);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<VehicleField, string>>>({});
  const clearError = (field: VehicleField) =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));

  const [ownership, setOwnership] = useState<VehicleOwnership>("customer");
  const [customerId, setCustomerId] = useState("");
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

  const customer = useCustomerPicker({
    value: customerId,
    onChange: (id) => {
      setCustomerId(id);
      clearError("customerId");
      // A customer added from the sidecar becomes the owner, whatever the ownership was.
      if (id) setOwnership("customer");
    },
    records: customers,
  });
  const location = useLocationPicker({ value: locationId, onChange: setLocationId });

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
        leftAdornment: <ColorDot color={entry.hex} />,
        keywords: [entry.label, entry.value],
      })),
    [],
  );

  useFormFill(open, [vehicle, defaultOwnership], () => {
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
  });

  const onSubmit = async () => {
    const refused: Partial<Record<VehicleField, string>> = {
      make: make.trim() ? undefined : t("Make is required"),
      model: model.trim() ? undefined : t("Model is required"),
      customerId: ownership === "customer" && !customerId ? t("Customer is required") : undefined,
    };
    setErrors(refused);
    const firstInvalid = (Object.keys(FIELD_IDS) as VehicleField[]).find((field) => refused[field]);
    if (firstInvalid) {
      fields.focus(firstInvalid);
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

  const sidecarActions: SidecarAction[] = [customer.quickAdd, location.quickAdd];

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
    <FormDialogShell fields={fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="3xl" title={isEdit ? t("Edit Vehicle") : t("Add Vehicle")}>
      <div>
        <FieldSection title={t("Vehicle")}>
          <div className="grid gap-4 grid-cols-2">
            <EntityPicker
              id={FIELD_IDS.make}
              name="make"
              label={t("Make")}
              required
              error={errors.make}
              options={makeOptions}
              value={make}
              onChange={(next) => {
                setMake(next);
                clearError("make");
                // The model chosen for another make may not exist for this one.
                if (next !== make) setModel("");
              }}
              placeholder={t("Pick a make")}
              searchPlaceholder={t("Search makes")}
              emptyLabel={t("No matches")}
            />
            <Field name="model" invalid={Boolean(errors.model)}>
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
                  aria-describedby={errors.model ? `${FIELD_IDS.model}-error` : undefined}
                  options={modelOptions}
                  value={model}
                  onChange={(next) => {
                    setModel(next);
                    clearError("model");
                  }}
                  placeholder={!make ? t("Pick a make first") : t("Pick a model")}
                  searchPlaceholder={t("Search models")}
                  emptyLabel={t("No matches")}
                  disabled={!make}
                />
              )}
              {errors.model ? <FieldError id={`${FIELD_IDS.model}-error`}>{errors.model}</FieldError> : null}
            </Field>
          </div>
          <div className="grid gap-4 grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-plate`}>{t("License Plate")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-plate`}
                value={licensePlate}
                onChange={(event) => setLicensePlate(event.target.value.toUpperCase())}
                placeholder={t("ABC-1234")}
                maxLength={15}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-year`}>{t("Year")}</FieldLabel>
              {optionalSelect(
                `${uid}-vehicle-year`,
                year,
                setYear,
                VEHICLE_YEAR_OPTIONS.map((option) => ({ value: String(option), label: String(option) })),
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-color`}>{t("Color")}</FieldLabel>
              <EntityPicker
                id={`${uid}-vehicle-color`}
                options={colorOptions}
                value={color}
                onChange={setColor}
                clearable
                placeholder={t("Select")}
                searchPlaceholder={t("Search...")}
                emptyLabel={t("No matches")}
              />
            </Field>
          </div>
          <div className="grid gap-4 grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-vin`}>{t("VIN")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-vin`}
                value={vin}
                onChange={(event) => setVin(event.target.value.toUpperCase())}
                placeholder={t("17 characters")}
                maxLength={17}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-mileage`}>{t("Mileage")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-mileage`}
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
          <div className="grid gap-4 grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-ownership`}>{t("Ownership")}</FieldLabel>
              <Select
                value={ownership}
                onValueChange={(value) => {
                  setOwnership(value as VehicleOwnership);
                  clearError("customerId");
                }}
              >
                <SelectTrigger id={`${uid}-vehicle-ownership`}>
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
              <EntityPicker
                {...customer.picker}
                id={FIELD_IDS.customerId}
                name="customerId"
                label={t("Customer")}
                required
                error={errors.customerId}
              />
            ) : null}
          </div>
          <EntityPicker {...location.picker} id={`${uid}-vehicle-location`} label={t("Location")} required />
        </FieldSection>

        <FieldSection title={t("Specifications")}>
          <div className="grid gap-4 grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-fuel`}>{t("Fuel Type")}</FieldLabel>
              {optionalSelect(
                `${uid}-vehicle-fuel`,
                fuelType,
                (value) => setFuelType(value as VehicleFuelType | ""),
                VEHICLE_FUEL_TYPE_VALUES.map((value) => ({ value, label: t(VEHICLE_FUEL_LABELS[value]) })),
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-transmission`}>{t("Transmission")}</FieldLabel>
              {optionalSelect(
                `${uid}-vehicle-transmission`,
                transmission,
                (value) => setTransmission(value as VehicleTransmission | ""),
                VEHICLE_TRANSMISSION_VALUES.map((value) => ({ value, label: t(VEHICLE_TRANSMISSION_LABELS[value]) })),
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-body`}>{t("Body Type")}</FieldLabel>
              {optionalSelect(
                `${uid}-vehicle-body`,
                bodyType,
                setBodyType,
                VEHICLE_BODY_TYPES.map((value) => ({ value, label: t(VEHICLE_BODY_TYPE_LABELS[value]) })),
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-engine-cc`}>{t("Engine Size (cc)")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-engine-cc`}
                type="number"
                inputMode="numeric"
                value={engineSizeCc}
                onChange={(event) => setEngineSizeCc(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-engine-kw`}>{t("Engine Power (kW)")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-engine-kw`}
                type="number"
                inputMode="numeric"
                value={enginePowerKw}
                onChange={(event) => setEnginePowerKw(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-drive`}>{t("Drive Type")}</FieldLabel>
              {optionalSelect(
                `${uid}-vehicle-drive`,
                driveType,
                setDriveType,
                VEHICLE_DRIVE_TYPES.map((value) => ({ value, label: t(VEHICLE_DRIVE_TYPE_LABELS[value]) })),
              )}
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${uid}-vehicle-trim`}>{t("Trim")}</FieldLabel>
            <Input
              id={`${uid}-vehicle-trim`}
              value={trim}
              onChange={(event) => setTrim(event.target.value)}
              placeholder="GT-Line, RS, …"
              maxLength={100}
            />
          </Field>
        </FieldSection>

        <FieldSection title={t("Service Intervals")}>
          <div className="grid gap-4 grid-cols-2">
            <DatePickerField
              label={t("Next Service Due")}
              value={nextServiceDueDate}
              onChange={setNextServiceDueDate}
              placeholder={t("Pick a date")}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-vehicle-next-service-mileage`}>{t("Next Service Mileage")}</FieldLabel>
              <Input
                id={`${uid}-vehicle-next-service-mileage`}
                type="number"
                inputMode="numeric"
                value={nextServiceDueMileage}
                onChange={(event) => setNextServiceDueMileage(event.target.value)}
              />
            </Field>
            <DatePickerField
              label={t("MOT / KTEO Due")}
              value={motDueDate}
              onChange={setMotDueDate}
              placeholder={t("Pick a date")}
            />
            <DatePickerField
              label={t("Insurance Expiry")}
              value={insuranceExpiryDate}
              onChange={setInsuranceExpiryDate}
              placeholder={t("Pick a date")}
            />
            <DatePickerField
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
          <Button type="submit" onClick={() => void onSubmit()} loading={submitting}>
            {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
            {isEdit ? t("Update Vehicle") : t("Add Vehicle")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default VehicleDialog;
