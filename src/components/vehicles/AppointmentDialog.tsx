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
import { Textarea } from "@/components/ui/textarea";
import { X, Save, Plus } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { Customer, Personnel, StoreCatalogItem } from "@/lib/storage";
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
  personnel?: Personnel[];
  services?: StoreCatalogItem[];
  initialStart?: Date;
  initialEnd?: Date;
  initialPersonnelId?: string;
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
  personnel = [],
  services = [],
  initialStart,
  initialEnd,
  initialPersonnelId,
  onSaved,
}: AppointmentDialogProps) => {
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);
  const isEdit = Boolean(appointment);
  const isUniversalScheduling = services.length > 0 || personnel.length > 0;

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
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

  const personnelOptions = useMemo(
    () =>
      personnel
        .filter((person) => person.employmentStatus === "active")
        .map((person) => ({
          value: person.id,
          label: person.preferredName || person.fullName,
          description: person.department ?? person.officialTitleLabelEn,
          keywords: [person.fullName, person.department ?? ""],
        })),
    [personnel],
  );

  const serviceOptions = useMemo(
    () =>
      services
        .filter(
          (service) => service.isActive !== false && service.itemType === "service",
        )
        .map((service) => ({
          value: service.id,
          label: service.customName,
          description: `${service.appointmentDurationMinutes ?? 30} ${t("minutes")}`,
          keywords: [service.customName, service.categoryLabel],
        })),
    [services],
  );

  useEffect(() => {
    if (!open) return;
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
      setPersonnelId(initialPersonnelId ?? "");
      setServiceId("");
      setStartAt(initialStart ?? tomorrow);
      setEndAt(initialEnd);
      setBayLabel("");
      setTechnicianName("");
      setStatus("scheduled");
      setAppointmentType("service");
      setNotes("");
      setLocationId("");
    }
  }, [open, appointment, initialEnd, initialPersonnelId, initialStart]);

  useEffect(() => {
    if (!serviceId || !startAt || appointment) return;
    const service = services.find((item) => item.id === serviceId);
    const duration = service?.appointmentDurationMinutes ?? 30;
    setEndAt(new Date(startAt.getTime() + duration * 60_000));
  }, [appointment, serviceId, services, startAt]);

  // Auto-fill customer from vehicle ownership
  useEffect(() => {
    if (!vehicleId || appointment) return;
    const vehicle = vehicles.find((v) => v.publicId === vehicleId);
    if (vehicle?.customerPublicId && !customerId) {
      setCustomerId(vehicle.customerPublicId);
    }
  }, [vehicleId, vehicles, appointment, customerId]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (services.length > 0 && !serviceId) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Choose a service before saving the appointment."),
        variant: "destructive",
      });
      return;
    }
    if (personnel.length > 0 && !personnelId) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Choose a staff member before saving the appointment."),
        variant: "destructive",
      });
      return;
    }
    const scheduledStart = startAt ? toLocalDateTimeString(startAt) : "";
    const scheduledEnd = endAt ? toLocalDateTimeString(endAt) : "";
    const selectedService = services.find((item) => item.id === serviceId);
    const validation = validateInput(serviceAppointmentSchema, {
      vehicleId: vehicleId || null,
      customerId: customerId || null,
      personnelId: personnelId || null,
      serviceId: serviceId || null,
      durationMinutes: selectedService?.appointmentDurationMinutes ?? undefined,
      totalPrice: selectedService?.defaultPrice,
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
      <FormDialogShell
        module="appointments"
        contentClassName="max-w-2xl"
        title={isEdit ? t("Edit Appointment") : t("Add Appointment")}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid gap-4 py-2 md:grid-cols-2">
            <Field>
              <FieldLabel>{t("Service")}</FieldLabel>
              <EntityPicker
                options={serviceOptions}
                value={serviceId || undefined}
                onChange={(next) => setServiceId(next ?? "")}
                placeholder={t("Pick a service")}
                searchPlaceholder={t("Search services")}
                emptyLabel={t("No services found")}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Staff member")}</FieldLabel>
              <EntityPicker
                options={personnelOptions}
                value={personnelId || undefined}
                onChange={(next) => setPersonnelId(next ?? "")}
                placeholder={t("Pick a staff member")}
                searchPlaceholder={t("Search personnel")}
                emptyLabel={t("No personnel found")}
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

            <DateTimePickerField
              label={t("Start Time")}
              required
              value={startAt}
              onChange={setStartAt}
              placeholder={t("Pick date & time")}
            />
            <DateTimePickerField
              label={t("End Time")}
              value={endAt}
              onChange={setEndAt}
              placeholder={t("Pick date & time")}
            />

            <Field>
              <FieldLabel>
                {isUniversalScheduling ? t("Room / resource") : t("Bay / Lift")}
              </FieldLabel>
              <Input
                value={bayLabel}
                onChange={(event) => setBayLabel(event.target.value)}
                maxLength={60}
                placeholder={
                  isUniversalScheduling
                    ? t("Optional room or resource")
                    : t("Optional bay or lift")
                }
              />
            </Field>
            {personnel.length === 0 ? (
              <Field>
                <FieldLabel>{t("Technician")}</FieldLabel>
                <Input
                  value={technicianName}
                  onChange={(event) => setTechnicianName(event.target.value)}
                  maxLength={200}
                  placeholder={t("Technician name")}
                />
              </Field>
            ) : null}

            {!isUniversalScheduling ? (
              <Field>
                <FieldLabel>{t("Type")}</FieldLabel>
                <Select
                  value={appointmentType}
                  onValueChange={(value) =>
                    setAppointmentType(value as ServiceAppointmentType)
                  }
                >
                  <SelectTrigger>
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
            ) : null}
            <Field>
              <FieldLabel>{t("Status")}</FieldLabel>
              <Select
                value={status}
                onValueChange={(value) =>
                  setStatus(value as ServiceAppointmentStatus)
                }
              >
                <SelectTrigger>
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

            <LocationSelect
              value={locationId}
              onChange={setLocationId}
              id="appointment-location"
              showQuickAdd={false}
            />

            <Field>
              <FieldLabel>{t("Vehicle (optional)")}</FieldLabel>
              <EntityPicker
                options={vehicleOptions}
                value={vehicleId || undefined}
                onChange={(next) => setVehicleId(next ?? "")}
                placeholder={t("Link a vehicle if relevant")}
                searchPlaceholder={t("Search vehicles")}
                emptyLabel={t("No vehicles found")}
              />
            </Field>

            <Field className="md:col-span-2">
              <FieldLabel>{t("Notes")}</FieldLabel>
              <Textarea
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
              />
            </Field>
          </div>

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
                  ? t("Update Appointment")
                  : t("Add Appointment")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default AppointmentDialog;
