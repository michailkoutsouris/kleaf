// Vehicles operation client-side storage helpers.
//
// Every mutation is a direct, awaited RPC with a fresh `clientMutationId`
// (receipt dedupe); the committed change refreshes every read
// (query-client.ts). Repair orders, appointments, sales listings and rentals
// all live in the single `pageData.getVehiclesPageData` payload; the vehicle
// check-in log has its own `checkInLog.listEntries`.

import {
  createClientPublicId,
  type InventoryItem,
} from "@/lib/storage";
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { saveSettingsChange } from "@/lib/settings-storage";
import type { EnumValue } from "@/shared/vocabulary";
import type { ACQUISITION_SOURCES, APPOINTMENT_STATUSES, APPOINTMENT_TYPES, CHECK_IN_ENTRY_TYPES, LISTING_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_STATUSES, SALE_PAYMENT_METHODS, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";


export type VehicleOwnership = EnumValue<typeof VEHICLE_OWNERSHIPS>;
export type VehicleFuelType = EnumValue<typeof VEHICLE_FUEL_TYPES>;
export type VehicleTransmission = EnumValue<typeof VEHICLE_TRANSMISSIONS>;
export type RepairOrderStatus = EnumValue<typeof REPAIR_ORDER_STATUSES>;
export type RepairOrderLineType = "labor" | "part" | "misc";
export type ServiceAppointmentStatus = EnumValue<typeof APPOINTMENT_STATUSES>;
export type ServiceAppointmentType = EnumValue<typeof APPOINTMENT_TYPES>;
export type VehicleSalesListingStatus = EnumValue<typeof LISTING_STATUSES>;
export type VehicleAcquisitionSource = EnumValue<typeof ACQUISITION_SOURCES>;
export type RentalAgreementStatus = EnumValue<typeof RENTAL_STATUSES>;
export type RentalPaymentStatus = EnumValue<typeof RENTAL_PAYMENT_STATUSES>;
export type CustomerSalePaymentMethod = EnumValue<typeof SALE_PAYMENT_METHODS>;

export type VehicleRecord = {
  id: string;
  publicId: string;
  ownership: VehicleOwnership;
  customerId?: string;
  vin?: string;
  licensePlate?: string;
  make: string;
  model: string;
  year?: number;
  trim?: string;
  bodyType?: string;
  fuelType?: VehicleFuelType;
  transmission?: VehicleTransmission;
  color?: string;
  engineSizeCc?: number;
  enginePowerKw?: number;
  driveType?: string;
  mileage?: number;
  mileageUpdatedAt?: string;
  firstRegistrationDate?: string;
  nextServiceDueDate?: string;
  nextServiceDueMileage?: number;
  motDueDate?: string;
  insuranceExpiryDate?: string;
  notes?: string;
  locationId?: string | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

type RepairOrderLine = {
  id: string;
  publicId: string;
  lineType: RepairOrderLineType;
  productServiceId?: string;
  inventoryItemId?: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  /** The gross, through the tax engine. */
  lineTotal?: number;
  taxGroupId?: string | null;
  netAmount?: number | null;
  taxAmount?: number | null;
  consumedFromStock?: boolean;
  notes?: string;
};

export type RepairOrderRecord = {
  id: string;
  publicId: string;
  vehicleId?: string;
  customerId?: string;
  status: RepairOrderStatus;
  openedAt?: string;
  closedAt?: string;
  mileageAtService?: number;
  complaint?: string;
  diagnosis?: string;
  recommendation?: string;
  technicianName?: string;
  serialNumber?: string | null;
  isWarrantyWork?: boolean;
  customerSaleId?: string;
  subtotalAmount?: number;
  discountAmount?: number;
  vatAmount?: number;
  totalAmount?: number;
  notes?: string;
  locationId?: string | null;
  isActive?: boolean;
  items: RepairOrderLine[];
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

export type ServiceAppointmentRecord = {
  id: string;
  publicId: string;
  vehicleId?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  personnelPublicId?: string;
  servicePublicId?: string;
  durationMinutes?: number;
  totalPrice?: number;
  source?: "internal" | "closure";
  scheduledStart: string;
  scheduledEnd?: string;
  bayLabel?: string;
  assignedTechnicianName?: string;
  status: ServiceAppointmentStatus;
  appointmentType: ServiceAppointmentType;
  notes?: string;
  repairOrderId?: string;
  locationId?: string | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

export type VehicleSalesListingRecord = {
  id: string;
  publicId: string;
  vehicleId?: string;
  acquisitionCost?: number;
  acquisitionDate?: string;
  acquisitionSource?: VehicleAcquisitionSource;
  askingPrice?: number;
  minimumPrice?: number;
  /** Its own tax group; none takes the buyer's, else the business default. */
  taxGroupId?: string | null;
  listingStatus: VehicleSalesListingStatus;
  listedAt?: string;
  soldAt?: string;
  soldPrice?: number;
  soldToCustomerId?: string;
  customerSaleId?: string;
  description?: string;
  featurePoints?: string[];
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

export type RentalAgreementRecord = {
  id: string;
  publicId: string;
  vehicleId?: string;
  customerId?: string;
  pickupAt: string;
  expectedReturnAt: string;
  actualReturnAt?: string;
  pickupMileage?: number;
  returnMileage?: number;
  dailyRate: number;
  depositAmount?: number;
  /** The gross: the days times the daily rate (or the final amount) through the tax engine. */
  totalAmount?: number;
  /** Its own tax group; none takes the customer's, else the business default. */
  taxGroupId?: string | null;
  netAmount?: number | null;
  taxAmount?: number | null;
  paymentStatus: RentalPaymentStatus;
  agreementStatus: RentalAgreementStatus;
  pickupLocation?: string;
  returnLocation?: string;
  damageNotes?: string;
  customerSaleId?: string;
  notes?: string;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

// ── Mutation arg helpers ────────────────────────────────────────────

function createStableRepairStockMovementId(
  repairOrderId: string,
  itemId: string,
  index: number,
) {
  const source = `${repairOrderId}:${itemId}:${index}`;
  let hash = 0x811c9dc5;
  for (let offset = 0; offset < source.length; offset += 1) {
    hash ^= source.charCodeAt(offset);
    hash = Math.imul(hash, 0x01000193);
  }
  return `MOV-${(hash >>> 0)
    .toString(36)
    .toUpperCase()
    .padStart(8, "0")
    .slice(-8)}`;
}

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    result[key] = entry;
  }
  return result as T;
}

// ── Vehicles ────────────────────────────────────────────────────────

type VehicleSavePayload = {
  ownership: VehicleOwnership;
  customerId?: string | null;
  vin?: string;
  licensePlate?: string;
  make: string;
  model: string;
  year?: number;
  trim?: string;
  bodyType?: string;
  fuelType?: VehicleFuelType;
  transmission?: VehicleTransmission;
  color?: string;
  engineSizeCc?: number;
  enginePowerKw?: number;
  driveType?: string;
  mileage?: number;
  firstRegistrationDate?: string;
  nextServiceDueDate?: string;
  nextServiceDueMileage?: number;
  motDueDate?: string;
  insuranceExpiryDate?: string;
  notes?: string;
  locationId?: string | null;
};

export async function saveVehicle(
  payload: VehicleSavePayload,
  options?: { id?: string; clientMutationId?: string },
): Promise<VehicleRecord> {
  const publicId = options?.id ?? createClientPublicId("VEH");
  const args = stripUndefined({
    id: publicId,
    ownership: payload.ownership,
    customerId: payload.customerId ?? undefined,
    vin: payload.vin,
    licensePlate: payload.licensePlate,
    make: payload.make,
    model: payload.model,
    year: payload.year,
    trim: payload.trim,
    bodyType: payload.bodyType,
    fuelType: payload.fuelType,
    transmission: payload.transmission,
    color: payload.color,
    engineSizeCc: payload.engineSizeCc,
    enginePowerKw: payload.enginePowerKw,
    driveType: payload.driveType,
    mileage: payload.mileage,
    firstRegistrationDate: payload.firstRegistrationDate,
    nextServiceDueDate: payload.nextServiceDueDate,
    nextServiceDueMileage: payload.nextServiceDueMileage,
    motDueDate: payload.motDueDate,
    insuranceExpiryDate: payload.insuranceExpiryDate,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
  });

  const saved = await rpcMutation<VehicleRecord>(api.vehicles.upsertVehicle, {
    ...args,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function deleteVehicle(id: string, cascade = false) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.vehicles.deleteVehicle,
    {
      id,
      ...(cascade ? { cascade: true } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
}

export async function updateVehicleMileage(id: string, mileage: number) {
  const saved = await rpcMutation<VehicleRecord>(
    api.vehicles.updateVehicleMileage,
    { id, mileage, clientMutationId: createClientMutationId() },
  );
  return saved;
}

// ── Repair Orders ───────────────────────────────────────────────────

type RepairOrderSavePayload = {
  vehicleId: string;
  customerId?: string | null;
  status: RepairOrderStatus;
  openedAt?: string;
  mileageAtService?: number;
  complaint?: string;
  diagnosis?: string;
  recommendation?: string;
  technicianName?: string;
  serialNumber?: string;
  isWarrantyWork?: boolean;
  discountAmount?: number;
  notes?: string;
  locationId?: string | null;
  items: Array<{
    id?: string;
    publicId?: string;
    lineType: RepairOrderLineType;
    productServiceId?: string;
    inventoryItemId?: string;
    description?: string;
    quantity: number;
    unitPrice: number;
    discountAmount?: number;
    /** The line's own tax group; none takes the customer's, the item's or the business default. */
    taxGroupId?: string;
    notes?: string;
  }>;
};

function buildRepairOrderItems(payload: RepairOrderSavePayload) {
  const usedPublicIds = new Set<string>();
  return payload.items.map((item): RepairOrderLine => {
    const candidatePublicId = item.publicId ?? item.id;
    const publicId =
      candidatePublicId && !usedPublicIds.has(candidatePublicId)
        ? candidatePublicId
        : createClientPublicId("ROI");
    usedPublicIds.add(publicId);
    return {
      id: publicId,
      publicId,
      lineType: item.lineType,
      productServiceId: item.productServiceId,
      inventoryItemId: item.inventoryItemId,
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount ?? 0,
      taxGroupId: item.taxGroupId,
      consumedFromStock: false,
      notes: item.notes,
    };
  });
}

export async function saveRepairOrder(
  payload: RepairOrderSavePayload,
  options?: { id?: string; clientMutationId?: string },
): Promise<RepairOrderRecord> {
  const publicId = options?.id ?? createClientPublicId("ROR");
  const items = buildRepairOrderItems(payload);
  const args = stripUndefined({
    id: publicId,
    vehicleId: payload.vehicleId,
    customerId: payload.customerId ?? undefined,
    status: payload.status,
    openedAt: payload.openedAt,
    mileageAtService: payload.mileageAtService,
    complaint: payload.complaint,
    diagnosis: payload.diagnosis,
    recommendation: payload.recommendation,
    technicianName: payload.technicianName,
    serialNumber: payload.serialNumber,
    isWarrantyWork: payload.isWarrantyWork,
    discountAmount: payload.discountAmount,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    items: items.map((item) =>
      stripUndefined({
        id: item.publicId,
        lineType: item.lineType,
        productServiceId: item.productServiceId,
        inventoryItemId: item.inventoryItemId,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountAmount: item.discountAmount,
        taxGroupId: item.taxGroupId ?? undefined,
        notes: item.notes,
      }),
    ),
  });

  const saved = await rpcMutation<RepairOrderRecord>(
    api.repairOrders.upsertRepairOrder,
    { ...args, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function deleteRepairOrder(
  id: string,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.repairOrders.deleteRepairOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function updateRepairOrderStatus(
  id: string,
  status: Exclude<RepairOrderStatus, "completed" | "invoiced">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<RepairOrderRecord>(
    api.repairOrders.updateRepairOrderStatus,
    { id, status, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function completeRepairOrder(id: string) {
  const saved = await rpcMutation<RepairOrderRecord>(
    api.repairOrders.completeRepairOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  return saved;
}

// ── Vehicle check-in log ────────────────────────────────────────────

export type CheckInEntryType = EnumValue<typeof CHECK_IN_ENTRY_TYPES>;

/** A walk-in, or an entry a repair order did not open on its own. */
export async function addCheckInEntry(entry: { vehiclePlate: string; entryType: CheckInEntryType; notes?: string }) {
  const saved = await rpcMutation(api.checkInLog.addEntry, {
    ...stripUndefined(entry),
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

/** Records the vehicle's departure. */
export async function closeCheckInEntry(id: string) {
  const saved = await rpcMutation(api.checkInLog.closeEntry, { id, clientMutationId: createClientMutationId() });
  return saved;
}

export async function deleteCheckInEntry(id: string) {
  const saved = await rpcMutation(api.checkInLog.deleteEntry, { id, clientMutationId: createClientMutationId() });
  return saved;
}

/** Whether a new repair order opens its check-in entry on its own (a setting the country preset seeded). */
export async function setCheckInAutoEntries(autoEntries: boolean) {
  return saveSettingsChange(api.settings.updateCountrySettings, { vehicleCheckInLog: { autoEntries } });
}

// ── Service Appointments ────────────────────────────────────────────

export type ServiceAppointmentSavePayload = {
  vehicleId?: string | null;
  customerId?: string | null;
  personnelId?: string | null;
  serviceId?: string | null;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  durationMinutes?: number;
  totalPrice?: number;
  source?: "internal" | "closure";
  scheduledStart: string;
  scheduledEnd?: string;
  bayLabel?: string;
  assignedTechnicianName?: string;
  status: ServiceAppointmentStatus;
  appointmentType: ServiceAppointmentType;
  notes?: string;
  locationId?: string | null;
};

/**
 * Every field a save sends, as the record has them. A save that changes a
 * few fields (a drag on the schedule, a dialog that does not show them all)
 * starts from this, so it never resets the rest (the workshop type, the vehicle).
 */
export function appointmentSaveFields(appointment: ServiceAppointmentRecord): ServiceAppointmentSavePayload {
  return {
    vehicleId: appointment.vehicleId ?? null,
    customerId: appointment.customerId ?? null,
    personnelId: appointment.personnelPublicId ?? null,
    serviceId: appointment.servicePublicId ?? null,
    customerName: appointment.customerName,
    customerPhone: appointment.customerPhone,
    customerEmail: appointment.customerEmail,
    durationMinutes: appointment.durationMinutes,
    totalPrice: appointment.totalPrice,
    source: appointment.source,
    scheduledStart: appointment.scheduledStart,
    scheduledEnd: appointment.scheduledEnd,
    bayLabel: appointment.bayLabel,
    assignedTechnicianName: appointment.assignedTechnicianName,
    status: appointment.status,
    appointmentType: appointment.appointmentType,
    notes: appointment.notes,
    locationId: appointment.locationId ?? null,
  };
}

export async function saveServiceAppointment(
  payload: ServiceAppointmentSavePayload,
  options?: {
    id?: string;
    clientMutationId?: string;
    expectedVersion?: number;
  },
): Promise<ServiceAppointmentRecord> {
  const publicId = options?.id ?? createClientPublicId("APT");
  const args = stripUndefined({
    id: publicId,
    vehicleId: payload.vehicleId,
    customerId: payload.customerId ?? undefined,
    personnelId: payload.personnelId ?? undefined,
    serviceId: payload.serviceId ?? undefined,
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    customerEmail: payload.customerEmail,
    durationMinutes: payload.durationMinutes,
    totalPrice: payload.totalPrice,
    source: payload.source,
    scheduledStart: payload.scheduledStart,
    scheduledEnd: payload.scheduledEnd,
    bayLabel: payload.bayLabel,
    assignedTechnicianName: payload.assignedTechnicianName,
    status: payload.status,
    appointmentType: payload.appointmentType,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    expectedVersion: options?.expectedVersion,
  });
  const saved = await rpcMutation<ServiceAppointmentRecord>(
    api.serviceAppointments.upsertServiceAppointment,
    {
      ...args,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  return saved;
}

export async function deleteServiceAppointment(
  id: string,
  options?: { expectedVersion?: number; clientMutationId?: string },
) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.serviceAppointments.deleteServiceAppointment,
    {
      id,
      expectedVersion: options?.expectedVersion,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  return saved;
}

export async function updateServiceAppointmentStatus(
  id: string,
  status: ServiceAppointmentStatus,
  options?: { expectedVersion?: number; clientMutationId?: string },
) {
  const saved = await rpcMutation<ServiceAppointmentRecord>(
    api.serviceAppointments.updateServiceAppointmentStatus,
    {
      id,
      status,
      expectedVersion: options?.expectedVersion,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  return saved;
}

export async function convertAppointmentToRepairOrder(
  id: string,
  options?: { repairOrderPublicId?: string; clientMutationId?: string },
) {
  const repairOrderPublicId =
    options?.repairOrderPublicId ?? createClientPublicId("ROR");
  const saved = await rpcMutation<{ repairOrderPublicId: string }>(
    api.serviceAppointments.convertAppointmentToRepairOrder,
    {
      id,
      repairOrderId: repairOrderPublicId,
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
}

// ── Vehicle Sales Listings ──────────────────────────────────────────

type VehicleSalesListingSavePayload = {
  vehicleId: string;
  acquisitionCost?: number;
  acquisitionDate?: string;
  acquisitionSource?: VehicleAcquisitionSource;
  askingPrice?: number;
  minimumPrice?: number;
  /** Null returns it to the buyer's or the business default. */
  taxGroupId?: string | null;
  listingStatus: VehicleSalesListingStatus;
  description?: string;
  featurePoints?: string[];
};

export async function saveVehicleSalesListing(
  payload: VehicleSalesListingSavePayload,
  options?: { id?: string; clientMutationId?: string },
): Promise<VehicleSalesListingRecord> {
  const publicId = options?.id ?? createClientPublicId("VSL");
  const args = stripUndefined({
    id: publicId,
    vehicleId: payload.vehicleId,
    acquisitionCost: payload.acquisitionCost,
    acquisitionDate: payload.acquisitionDate,
    acquisitionSource: payload.acquisitionSource,
    askingPrice: payload.askingPrice,
    minimumPrice: payload.minimumPrice,
    taxGroupId: payload.taxGroupId,
    listingStatus: payload.listingStatus,
    description: payload.description,
    featurePoints: payload.featurePoints,
  });

  const saved = await rpcMutation<VehicleSalesListingRecord>(
    api.vehicleSalesListings.upsertVehicleSalesListing,
    { ...args, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function deleteVehicleSalesListing(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.vehicleSalesListings.deleteVehicleSalesListing,
    { id, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function updateVehicleSalesListingStatus(
  id: string,
  listingStatus: Exclude<VehicleSalesListingStatus, "sold">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<VehicleSalesListingRecord>(
    api.vehicleSalesListings.updateVehicleSalesListingStatus,
    { id, listingStatus, clientMutationId: createClientMutationId() },
  );
  return saved;
}

// ── Rental Agreements ───────────────────────────────────────────────

type RentalAgreementSavePayload = {
  vehicleId: string;
  customerId: string;
  pickupAt: string;
  expectedReturnAt: string;
  pickupMileage?: number;
  dailyRate: number;
  /** Null returns it to the customer's or the business default. */
  taxGroupId?: string | null;
  depositAmount?: number;
  paymentStatus: RentalPaymentStatus;
  agreementStatus: RentalAgreementStatus;
  pickupLocation?: string;
  returnLocation?: string;
  damageNotes?: string;
  notes?: string;
};

export async function saveRentalAgreement(
  payload: RentalAgreementSavePayload,
  options?: { id?: string; clientMutationId?: string },
): Promise<RentalAgreementRecord> {
  const publicId = options?.id ?? createClientPublicId("RNT");
  const args = stripUndefined({
    id: publicId,
    vehicleId: payload.vehicleId,
    customerId: payload.customerId,
    pickupAt: payload.pickupAt,
    expectedReturnAt: payload.expectedReturnAt,
    pickupMileage: payload.pickupMileage,
    dailyRate: payload.dailyRate,
    taxGroupId: payload.taxGroupId,
    depositAmount: payload.depositAmount,
    paymentStatus: payload.paymentStatus,
    agreementStatus: payload.agreementStatus,
    pickupLocation: payload.pickupLocation,
    returnLocation: payload.returnLocation,
    damageNotes: payload.damageNotes,
    notes: payload.notes,
  });

  const saved = await rpcMutation<RentalAgreementRecord>(
    api.rentalAgreements.upsertRentalAgreement,
    { ...args, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function deleteRentalAgreement(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.rentalAgreements.deleteRentalAgreement,
    { id, clientMutationId: createClientMutationId() },
  );
  return saved;
}

export async function updateRentalAgreementStatus(
  id: string,
  agreementStatus: Exclude<RentalAgreementStatus, "completed">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<RentalAgreementRecord>(
    api.rentalAgreements.updateRentalAgreementStatus,
    { id, agreementStatus, clientMutationId: createClientMutationId() },
  );
  return saved;
}
