import { useEffect, useMemo, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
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
  SERVICE_APPOINTMENT_STATUS_VALUES,
  SERVICE_APPOINTMENT_TYPE_VALUES,
  serviceAppointmentSchema,
  validateInput,
} from "@/lib/validation";
import {
  saveServiceAppointment,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
  type ServiceAppointmentType,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  formatVehicleHeadline,
} from "./vehicle-ui";


interface AppointmentDialogProps {
  open: boolean;
  onClose: () => void;
  appointment?: ServiceAppointmentRecord;
  vehicles: VehicleRecord[];
  customers: Customer[];
  onSaved?: (appointment: ServiceAppointmentRecord) => void;
}

/** Parse a stored "YYYY-MM-DDTHH:mm" (local) into a Date. */
function parseLocalDateTime(value: string | null | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** Format a Date back to "YYYY-MM-DDTHH:mm" (local, no timezone). */
function toLocalDateTimeString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const AppointmentDialog = ({
  open,
  onClose,
  appointment,
  vehicles,
  customers,
  onSaved,
}: AppointmentDialogProps) => {
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const [startError, setStartError] = useState(false);
  const isEdit = Boolean(appointment);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  // A staff member and a service set in Appointments are kept as they are.
  const [personnelId, setPersonnelId] = useState("");
  const [serviceId, setServiceId] = useState("");
  // Entities created via sidecar quick-add, merged into the pickers.
  const [extraVehicles, setExtraVehicles] = useState<VehicleRecord[]>([]);
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [startAt, setStartAt] = useState<Date | undefined>(undefined);
  const [endAt, setEndAt] = useState<Date | undefined>(undefined);
  const [bayLabel, setBayLabel] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [status, setStatus] =
    useState<ServiceAppointmentStatus>("scheduled");
  const [appointmentType, setAppointmentType] =
    useState<ServiceAppointmentType>("service");
  const [notes, setNotes] = useState("");
  const [locationId, setLocationId] = useState("");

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
        ],
      })),
    [allVehicles],
  );

  const customerOptions = useMemo(
    () =>
      allCustomers.map((customer) => ({
        value: customer.id,
        label: customer.full_name,
        description: customer.phone ?? customer.email ?? "",
        keywords: [
          customer.full_name,
          customer.phone ?? "",
          customer.email ?? "",
        ],
      })),
    [allCustomers],
  );

  useEffect(() => {
    if (!open) return;
    setStartError(false);
    if (appointment) {
      setVehicleId(appointment.vehiclePublicId ?? "");
      setCustomerId(appointment.customerPublicId ?? "");
      setPersonnelId(appointment.personnelPublicId ?? "");
      setServiceId(appointment.servicePublicId ?? "");
      setStartAt(parseLocalDateTime(appointment.scheduledStart));
      setEndAt(parseLocalDateTime(appointment.scheduledEnd));
      setBayLabel(appointment.bayLabel ?? "");
      setTechnicianName(appointment.assignedTechnicianName ?? "");
      setStatus(appointment.status);
      setAppointmentType(appointment.appointmentType);
      setNotes(appointment.notes ?? "");
      setLocationId(appointment.locationId ?? "");
    } else {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      tomorrow.setHours(9, 0, 0, 0);
      setVehicleId("");
      setCustomerId("");
      setPersonnelId("");
      setServiceId("");
      setStartAt(tomorrow);
      setEndAt(undefined);
      setBayLabel("");
      setTechnicianName("");
      setStatus("scheduled");
      setAppointmentType("service");
      setNotes("");
      setLocationId("");
    }
  }, [open, appointment]);

  // Auto-fill customer from vehicle ownership
  useEffect(() => {
    if (!vehicleId || appointment) return;
    const vehicle = vehicles.find((v) => v.publicId === vehicleId);
    if (vehicle?.customerPublicId && !customerId) {
      setCustomerId(vehicle.customerPublicId);
    }
  }, [vehicleId, vehicles, appointment, customerId]);

  const onSubmit = async () => {
    if (!startAt) {
      setStartError(true);
      document.getElementById("appointment-start")?.focus();
      return;
    }
    const scheduledStart = startAt ? toLocalDateTimeString(startAt) : "";
    const scheduledEnd = endAt ? toLocalDateTimeString(endAt) : "";
    const validation = validateInput(serviceAppointmentSchema, {
      vehicleId: vehicleId || null,
      customerId: customerId || null,
      personnelId: personnelId || null,
      serviceId: serviceId || null,
      scheduledStart,
      scheduledEnd: scheduledEnd || undefined,
      bayLabel: bayLabel.trim() || undefined,
      assignedTechnicianName: technicianName.trim() || undefined,
      status,
      appointmentType,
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
      const saved = await saveServiceAppointment(
        {
          vehicleId: validation.data.vehicleId ?? null,
          customerId: validation.data.customerId ?? null,
          personnelId: validation.data.personnelId ?? null,
          serviceId: validation.data.serviceId ?? null,
          durationMinutes: validation.data.durationMinutes,
          totalPrice: validation.data.totalPrice,
          scheduledStart: validation.data.scheduledStart,
          scheduledEnd: validation.data.scheduledEnd,
          bayLabel: validation.data.bayLabel,
          assignedTechnicianName: validation.data.assignedTechnicianName,
          status: validation.data.status,
          appointmentType: validation.data.appointmentType,
          notes: validation.data.notes,
          locationId: locationId || undefined,
        },
        {
          id: appointment?.publicId,
          expectedVersion: appointment?.version,
        },
      );
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("appointments")],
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
      <FormDialogShell contentClassName="max-w-3xl" title={isEdit ? t("Edit Appointment") : t("Add Appointment")}>
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the location). The footer's primary
            button saves; the shell sends Enter to it. */}
        <div>
          <FieldSection title={t("Appointment")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="appointment-vehicle">{t("Vehicle")}</FieldLabel>
                <EntityPicker
                  id="appointment-vehicle"
                  options={vehicleOptions}
                  value={vehicleId || undefined}
                  onChange={(next) => setVehicleId(next ?? "")}
                  placeholder={t("Link a vehicle if relevant")}
                  searchPlaceholder={t("Search vehicles")}
                  emptyLabel={t("No vehicles found")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="appointment-customer">{t("Customer")}</FieldLabel>
                <EntityPicker
                  id="appointment-customer"
                  options={customerOptions}
                  value={customerId || undefined}
                  onChange={(next) => setCustomerId(next ?? "")}
                  placeholder={t("Pick a customer")}
                  searchPlaceholder={t("Search customers")}
                  emptyLabel={t("No customers found")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="appointment-type">{t("Type")}</FieldLabel>
                <Select value={appointmentType} onValueChange={(value) => setAppointmentType(value as ServiceAppointmentType)}>
                  <SelectTrigger id="appointment-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_APPOINTMENT_TYPE_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(APPOINTMENT_TYPE_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="appointment-status">{t("Status")}</FieldLabel>
                <Select value={status} onValueChange={(value) => setStatus(value as ServiceAppointmentStatus)}>
                  <SelectTrigger id="appointment-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SERVICE_APPOINTMENT_STATUS_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(APPOINTMENT_STATUS_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("When")}>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="grid gap-1.5">
                <DateTimePickerField
                  id="appointment-start"
                  invalid={startError}
                  describedBy={startError ? "appointment-start-error" : undefined}
                  label={t("Start Time")}
                  required
                  value={startAt}
                  onChange={(next) => {
                    setStartAt(next);
                    setStartError(false);
                  }}
                  placeholder={t("Pick date & time")}
                />
                {startError ? <FieldError id="appointment-start-error">{t("Pick when the appointment starts.")}</FieldError> : null}
              </div>
              <DateTimePickerField
                label={t("End Time")}
                value={endAt}
                onChange={setEndAt}
                placeholder={t("Pick date & time")}
              />
            </div>
          </FieldSection>

          <FieldSection title={t("Workshop")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="appointment-bay">{t("Bay / Lift")}</FieldLabel>
                <Input
                  id="appointment-bay"
                  value={bayLabel}
                  onChange={(event) => setBayLabel(event.target.value)}
                  maxLength={60}
                  placeholder={t("Optional bay or lift")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="appointment-technician">{t("Technician")}</FieldLabel>
                <Input
                  id="appointment-technician"
                  value={technicianName}
                  onChange={(event) => setTechnicianName(event.target.value)}
                  maxLength={200}
                  placeholder={t("Technician name")}
                />
              </Field>
            </div>
            <LocationSelect value={locationId} onChange={setLocationId} id="appointment-location" showQuickAdd={false} />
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
              {isEdit ? t("Update Appointment") : t("Add Appointment")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default AppointmentDialog;
