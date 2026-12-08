// Vehicles operation client-side storage helpers.
//
// Every mutation is a direct, awaited RPC with a fresh `clientMutationId`
// (receipt dedupe) followed by TanStack Query invalidation of what it changed.
// Repair orders, appointments, sales listings and rentals all live in the
// single `pageData.getVehiclesPageData` payload; the vehicle check-in log has
// its own `checkInLog.listEntries`.

import {
  createClientPublicId,
  INVENTORY_STOCK_RPC_QUERIES,
  type InventoryItem,
} from "@/lib/storage";
import {
  createClientMutationId,
  rpcApi,
  rpcMutation,
} from "@/lib/rpc-client";
import { invalidateRpc, removeRpcPageRow, upsertRpcPageRow } from "@/lib/query-client";
import { saveSettingsChange } from "@/lib/settings-storage";

// The command palette searches vehicles.listVehicles.
const VEHICLES_RPC_QUERIES = ["pageData.getVehiclesPageData", "vehicles.listVehicles"] as const;
export const CHECK_IN_LOG_RPC_QUERIES = ["checkInLog.listEntries"] as const;
/** A repair order's write: the vehicles page, and the check-in entry a new order opens. */
const REPAIR_ORDER_RPC_QUERIES = [...VEHICLES_RPC_QUERIES, ...CHECK_IN_LOG_RPC_QUERIES];
/** A sales listing's write: the vehicles page, the listing and rental lists and the calendar that shows them. */
export const LISTING_RPC_QUERIES = [
  ...VEHICLES_RPC_QUERIES,
  "vehicleSalesListings.listVehicleSalesListings",
  "rentalAgreements.listRentalAgreements",
  "calendar.listCalendarPageData",
];
/** A rental's write: what a listing's refreshes, and the check-in entry a new rental opens. */
export const RENTAL_RPC_QUERIES = [...LISTING_RPC_QUERIES, ...CHECK_IN_LOG_RPC_QUERIES];
/** What an appointment change can alter: the pages that list appointments, a staff member's free slots and the calendar. */
export const APPOINTMENTS_RPC_QUERIES = [
  "pageData.getVehiclesPageData",
  "pageData.getAppointmentsPageData",
  "serviceAppointments.getAvailableSlots",
  "calendar.listCalendarPageData",
] as const;

export type VehicleOwnership =
  | "customer"
  | "dealer_stock"
  | "rental_fleet";
export type VehicleFuelType =
  | "petrol"
  | "diesel"
  | "hybrid"
  | "electric"
  | "lpg"
  | "cng"
  | "other";
export type VehicleTransmission =
  | "manual"
  | "automatic"
  | "cvt"
  | "dct"
  | "other";
export type RepairOrderStatus =
  | "draft"
  | "estimate"
  | "approved"
  | "in_progress"
  | "awaiting_parts"
  | "completed"
  | "invoiced"
  | "cancelled";
export type RepairOrderLineType = "labor" | "part" | "misc";
export type ServiceAppointmentStatus =
  | "scheduled"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "no_show"
  | "cancelled";
export type ServiceAppointmentType =
  | "service"
  | "diagnosis"
  | "mot"
  | "tire_swap"
  | "bodywork"
  | "other";
export type VehicleSalesListingStatus =
  | "draft"
  | "available"
  | "reserved"
  | "sold"
  | "withdrawn";
export type VehicleAcquisitionSource =
  | "trade_in"
  | "auction"
  | "private"
  | "dealer"
  | "other";
export type RentalAgreementStatus =
  | "reserved"
  | "active"
  | "completed"
  | "cancelled"
  | "overdue";
export type RentalPaymentStatus =
  | "unpaid"
  | "deposit_paid"
  | "paid"
  | "refunded";
export type CustomerSalePaymentMethod =
  | "cash"
  | "card"
  | "transfer"
  | "other";

export type VehicleRecord = {
  id: string;
  publicId: string;
  ownership: VehicleOwnership;
  customerPublicId?: string;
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
  productServicePublicId?: string;
  inventoryItemPublicId?: string;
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
  vehiclePublicId?: string;
  customerPublicId?: string;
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
  customerSalePublicId?: string;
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
  vehiclePublicId?: string;
  customerPublicId?: string;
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
  repairOrderPublicId?: string;
  locationId?: string | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt?: number;
  version?: number;
};

export type VehicleSalesListingRecord = {
  id: string;
  publicId: string;
  vehiclePublicId?: string;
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
  soldToCustomerPublicId?: string;
  customerSalePublicId?: string;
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
  vehiclePublicId?: string;
  customerPublicId?: string;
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
  customerSalePublicId?: string;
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
    syncId: publicId,
  });

  const saved = await rpcMutation<VehicleRecord>(rpcApi.vehicles.upsertVehicle, {
    ...args,
    clientMutationId: createClientMutationId(),
  });
  // Write-through: the save fn returns the server row that matches the
  // vehicles page-data field row; prime it so the row appears immediately.
  upsertRpcPageRow("pageData.getVehiclesPageData", "vehicles", saved);
  invalidateRpc(VEHICLES_RPC_QUERIES);
  return saved;
}

export async function deleteVehicle(id: string, cascade = false) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.vehicles.deleteVehicle,
    {
      id,
      ...(cascade ? { cascade: true } : {}),
      clientMutationId: createClientMutationId(),
    },
  );
  removeRpcPageRow("pageData.getVehiclesPageData", "vehicles", id);
  // A cascade takes its open repair orders and upcoming appointments with it.
  invalidateRpc([...new Set([...VEHICLES_RPC_QUERIES, ...APPOINTMENTS_RPC_QUERIES])]);
  return saved;
}

export async function updateVehicleMileage(id: string, mileage: number) {
  const saved = await rpcMutation<VehicleRecord>(
    rpcApi.vehicles.updateVehicleMileage,
    { id, mileage, clientMutationId: createClientMutationId() },
  );
  invalidateRpc(VEHICLES_RPC_QUERIES);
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
      productServicePublicId: item.productServiceId,
      inventoryItemPublicId: item.inventoryItemId,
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
        productServiceId: item.productServicePublicId,
        inventoryItemId: item.inventoryItemPublicId,
        description: item.description,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountAmount: item.discountAmount,
        taxGroupId: item.taxGroupId ?? undefined,
        notes: item.notes,
      }),
    ),
    syncId: publicId,
  });

  const saved = await rpcMutation<RepairOrderRecord>(
    rpcApi.repairOrders.upsertRepairOrder,
    { ...args, clientMutationId: createClientMutationId() },
  );
  upsertRpcPageRow("pageData.getVehiclesPageData", "repairOrders", saved);
  invalidateRpc(REPAIR_ORDER_RPC_QUERIES);
  return saved;
}

export async function deleteRepairOrder(
  id: string,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.repairOrders.deleteRepairOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  removeRpcPageRow("pageData.getVehiclesPageData", "repairOrders", id);
  invalidateRpc(REPAIR_ORDER_RPC_QUERIES);
  return saved;
}

export async function updateRepairOrderStatus(
  id: string,
  status: Exclude<RepairOrderStatus, "completed" | "invoiced">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<RepairOrderRecord>(
    rpcApi.repairOrders.updateRepairOrderStatus,
    { id, status, clientMutationId: createClientMutationId() },
  );
  invalidateRpc(REPAIR_ORDER_RPC_QUERIES);
  return saved;
}

export async function completeRepairOrder(id: string) {
  const saved = await rpcMutation<RepairOrderRecord>(
    rpcApi.repairOrders.completeRepairOrder,
    { id, clientMutationId: createClientMutationId() },
  );
  // Completion takes the parts out of stock and closes the order's check-in entry.
  invalidateRpc([...REPAIR_ORDER_RPC_QUERIES, ...INVENTORY_STOCK_RPC_QUERIES]);
  return saved;
}

// ── Vehicle check-in log ────────────────────────────────────────────

export type CheckInEntryType = "service" | "rental" | "wash" | "parking" | "other";

/** A walk-in, or an entry a repair order did not open on its own. */
export async function addCheckInEntry(entry: { vehiclePlate: string; entryType: CheckInEntryType; notes?: string }) {
  const saved = await rpcMutation(rpcApi.checkInLog.addEntry, {
    ...stripUndefined(entry),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(CHECK_IN_LOG_RPC_QUERIES);
  return saved;
}

/** Records the vehicle's departure. */
export async function closeCheckInEntry(id: string) {
  const saved = await rpcMutation(rpcApi.checkInLog.closeEntry, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(CHECK_IN_LOG_RPC_QUERIES);
  return saved;
}

export async function deleteCheckInEntry(id: string) {
  const saved = await rpcMutation(rpcApi.checkInLog.deleteEntry, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(CHECK_IN_LOG_RPC_QUERIES);
  return saved;
}

/** Whether a new repair order opens its check-in entry on its own (a setting the country preset seeded). */
export async function setCheckInAutoEntries(autoEntries: boolean) {
  return saveSettingsChange(rpcApi.settings.updateCountrySettings, { vehicleCheckInLog: { autoEntries } });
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
    vehicleId: appointment.vehiclePublicId ?? null,
    customerId: appointment.customerPublicId ?? null,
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
    syncId: publicId,
  });
  const saved = await rpcMutation<ServiceAppointmentRecord>(
    rpcApi.serviceAppointments.upsertServiceAppointment,
    {
      ...args,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  upsertRpcPageRow("pageData.getVehiclesPageData", "appointments", saved);
  upsertRpcPageRow("pageData.getAppointmentsPageData", "appointments", saved);
  invalidateRpc(APPOINTMENTS_RPC_QUERIES);
  return saved;
}

export async function deleteServiceAppointment(
  id: string,
  options?: { expectedVersion?: number; clientMutationId?: string },
) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.serviceAppointments.deleteServiceAppointment,
    {
      id,
      expectedVersion: options?.expectedVersion,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  removeRpcPageRow("pageData.getVehiclesPageData", "appointments", id);
  removeRpcPageRow("pageData.getAppointmentsPageData", "appointments", id);
  invalidateRpc(APPOINTMENTS_RPC_QUERIES);
  return saved;
}

export async function updateServiceAppointmentStatus(
  id: string,
  status: ServiceAppointmentStatus,
  options?: { expectedVersion?: number; clientMutationId?: string },
) {
  const saved = await rpcMutation<ServiceAppointmentRecord>(
    rpcApi.serviceAppointments.updateServiceAppointmentStatus,
    {
      id,
      status,
      expectedVersion: options?.expectedVersion,
      clientMutationId: options?.clientMutationId ?? createClientMutationId(),
    },
  );
  invalidateRpc(APPOINTMENTS_RPC_QUERIES);
  return saved;
}

export async function convertAppointmentToRepairOrder(
  id: string,
  options?: { repairOrderPublicId?: string; clientMutationId?: string },
) {
  const repairOrderPublicId =
    options?.repairOrderPublicId ?? createClientPublicId("ROR");
  const saved = await rpcMutation<{ repairOrderPublicId: string }>(
    rpcApi.serviceAppointments.convertAppointmentToRepairOrder,
    {
      id,
      repairOrderId: repairOrderPublicId,
      syncId: repairOrderPublicId,
      clientMutationId: createClientMutationId(),
    },
  );
  // The new order opens its check-in entry as any new order does.
  invalidateRpc([...APPOINTMENTS_RPC_QUERIES, ...CHECK_IN_LOG_RPC_QUERIES]);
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
    syncId: publicId,
  });

  const saved = await rpcMutation<VehicleSalesListingRecord>(
    rpcApi.vehicleSalesListings.upsertVehicleSalesListing,
    { ...args, clientMutationId: createClientMutationId() },
  );
  upsertRpcPageRow("pageData.getVehiclesPageData", "listings", saved);
  invalidateRpc(LISTING_RPC_QUERIES);
  return saved;
}

export async function deleteVehicleSalesListing(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.vehicleSalesListings.deleteVehicleSalesListing,
    { id, clientMutationId: createClientMutationId() },
  );
  removeRpcPageRow("pageData.getVehiclesPageData", "listings", id);
  invalidateRpc(LISTING_RPC_QUERIES);
  return saved;
}

export async function updateVehicleSalesListingStatus(
  id: string,
  listingStatus: Exclude<VehicleSalesListingStatus, "sold">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<VehicleSalesListingRecord>(
    rpcApi.vehicleSalesListings.updateVehicleSalesListingStatus,
    { id, listingStatus, clientMutationId: createClientMutationId() },
  );
  invalidateRpc(LISTING_RPC_QUERIES);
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
    syncId: publicId,
  });

  const saved = await rpcMutation<RentalAgreementRecord>(
    rpcApi.rentalAgreements.upsertRentalAgreement,
    { ...args, clientMutationId: createClientMutationId() },
  );
  upsertRpcPageRow("pageData.getVehiclesPageData", "rentals", saved);
  invalidateRpc(RENTAL_RPC_QUERIES);
  return saved;
}

export async function deleteRentalAgreement(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    rpcApi.rentalAgreements.deleteRentalAgreement,
    { id, clientMutationId: createClientMutationId() },
  );
  removeRpcPageRow("pageData.getVehiclesPageData", "rentals", id);
  invalidateRpc(RENTAL_RPC_QUERIES);
  return saved;
}

export async function updateRentalAgreementStatus(
  id: string,
  agreementStatus: Exclude<RentalAgreementStatus, "completed">,
  options?: { clientMutationId?: string },
) {
  const saved = await rpcMutation<RentalAgreementRecord>(
    rpcApi.rentalAgreements.updateRentalAgreementStatus,
    { id, agreementStatus, clientMutationId: createClientMutationId() },
  );
  invalidateRpc(RENTAL_RPC_QUERIES);
  return saved;
}
