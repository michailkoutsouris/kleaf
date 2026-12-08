import { APPOINTMENT_STATUS } from "@/components/appointments/appointment-ui";
import { useEffect, useState, useId } from "react";

import { useLocationPicker } from "@/components/locations/location-picker";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { useVehiclePicker } from "@/components/vehicles/vehicle-picker";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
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
import { dateTimeValueOf, toDateTimeValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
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
import { EntityPicker } from "@/components/ui/entity-picker";
import {
  APPOINTMENT_TYPE_LABELS,
} from "./vehicle-ui";


interface AppointmentDialogProps {
  open: boolean;
  onClose: () => void;
  appointment?: ServiceAppointmentRecord;
  vehicles: VehicleRecord[];
  customers: Customer[];
  onSaved?: (appointment: ServiceAppointmentRecord) => void;
}

const AppointmentDialog = ({
  open,
  onClose,
  appointment,
  vehicles,
  customers,
  onSaved,
}: AppointmentDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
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
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [bayLabel, setBayLabel] = useState("");
  const [technicianName, setTechnicianName] = useState("");
  const [status, setStatus] =
    useState<ServiceAppointmentStatus>("scheduled");
  const [appointmentType, setAppointmentType] =
    useState<ServiceAppointmentType>("service");
  const [notes, setNotes] = useState("");
  const [locationId, setLocationId] = useState("");

  const vehicle = useVehiclePicker({ value: vehicleId, onChange: setVehicleId, records: vehicles });
  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId, records: customers });
  const location = useLocationPicker({ value: locationId, onChange: setLocationId });

  useFormFill(open, [appointment], () => {
    setStartError(false);
    if (appointment) {
      setVehicleId(appointment.vehiclePublicId ?? "");
      setCustomerId(appointment.customerPublicId ?? "");
      setPersonnelId(appointment.personnelPublicId ?? "");
      setServiceId(appointment.servicePublicId ?? "");
      setStartAt(dateTimeValueOf(appointment.scheduledStart));
      setEndAt(dateTimeValueOf(appointment.scheduledEnd));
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
      setStartAt(toDateTimeValue(tomorrow));
      setEndAt("");
      setBayLabel("");
      setTechnicianName("");
      setStatus("scheduled");
      setAppointmentType("service");
      setNotes("");
      setLocationId("");
    }
  });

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
      fields.focus("appointment-start");
      return;
    }
    const scheduledStart = startAt;
    const scheduledEnd = endAt;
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

  const sidecarActions: SidecarAction[] = [customer.quickAdd, vehicle.quickAdd, location.quickAdd];

  return (
    <FormDialogShell fields={fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="3xl" title={isEdit ? t("Edit Appointment") : t("Add Appointment")}>
      <div>
        <FieldSection title={t("Appointment")}>
          <div className="grid gap-4 grid-cols-2">
            <EntityPicker {...vehicle.picker} id={`${uid}-appointment-vehicle`} label={t("Vehicle")} clearable />
            <EntityPicker {...customer.picker} id={`${uid}-appointment-customer`} label={t("Customer")} clearable />
            <Field>
              <FieldLabel htmlFor={`${uid}-appointment-type`}>{t("Type")}</FieldLabel>
              <Select value={appointmentType} onValueChange={(value) => setAppointmentType(value as ServiceAppointmentType)}>
                <SelectTrigger id={`${uid}-appointment-type`}>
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
              <FieldLabel htmlFor={`${uid}-appointment-status`}>{t("Status")}</FieldLabel>
              <Select value={status} onValueChange={(value) => setStatus(value as ServiceAppointmentStatus)}>
                <SelectTrigger id={`${uid}-appointment-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SERVICE_APPOINTMENT_STATUS_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {APPOINTMENT_STATUS.label(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </FieldSection>

        <FieldSection title={t("When")}>
          <div className="grid gap-4 grid-cols-2">
            <DateTimePickerField
              id={`${uid}-appointment-start`}
              name="appointment-start"
              label={t("Start Time")}
              required
              error={startError && t("Pick when the appointment starts.")}
              value={startAt}
              onChange={(next) => {
                setStartAt(next);
                setStartError(false);
              }}
            />
            <DateTimePickerField label={t("End Time")} value={endAt} onChange={setEndAt} />
          </div>
        </FieldSection>

        <FieldSection title={t("Workshop")}>
          <div className="grid gap-4 grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${uid}-appointment-bay`}>{t("Bay / Lift")}</FieldLabel>
              <Input
                id={`${uid}-appointment-bay`}
                value={bayLabel}
                onChange={(event) => setBayLabel(event.target.value)}
                maxLength={60}
                placeholder={t("Optional bay or lift")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-appointment-technician`}>{t("Technician")}</FieldLabel>
              <Input
                id={`${uid}-appointment-technician`}
                value={technicianName}
                onChange={(event) => setTechnicianName(event.target.value)}
                maxLength={200}
                placeholder={t("Technician name")}
              />
            </Field>
          </div>
          <EntityPicker {...location.picker} id={`${uid}-appointment-location`} label={t("Location")} required />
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
          <Button type="submit" onClick={() => void onSubmit()} loading={submitting}>
            {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
            {isEdit ? t("Update Appointment") : t("Add Appointment")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default AppointmentDialog;
