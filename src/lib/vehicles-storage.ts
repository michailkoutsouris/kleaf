// Vehicles operation client-side storage helpers.
//
// Every mutation is a direct, awaited RPC with a fresh `clientMutationId`
// (receipt dedupe); the committed change refreshes every read
// (query-client.ts). Repair orders, sales listings and rentals
// all live in the single `pageData.getVehiclesPageData` payload; the vehicle
// check-in log has its own `checkInLog.listEntries`.

import { publicIdWith } from "@/shared/public-ids";
import type { InventoryItem } from "@/lib/inventory-storage";
import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { ACQUISITION_SOURCES, CHECK_IN_ENTRY_TYPES, LISTING_STATUSES, RENTAL_PAYMENT_STATUSES, RENTAL_STATUSES, REPAIR_ORDER_STATUSES, SALE_PAYMENT_METHODS, VEHICLE_FUEL_TYPES, VEHICLE_OWNERSHIPS, VEHICLE_TRANSMISSIONS } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";


export type VehicleOwnership = EnumValue<typeof VEHICLE_OWNERSHIPS>;
export type VehicleFuelType = EnumValue<typeof VEHICLE_FUEL_TYPES>;
export type VehicleTransmission = EnumValue<typeof VEHICLE_TRANSMISSIONS>;
export type RepairOrderStatus = EnumValue<typeof REPAIR_ORDER_STATUSES>;
export type RepairOrderLineType = "labor" | "part" | "misc";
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
  /** The staff member doing the work (PER-). */
  technicianId?: string | null;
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
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
): Promise<VehicleRecord> {
  const publicId = editing?.publicId ?? publicIdWith("VEH");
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
    expectedVersion: editing?.version,
  });
  return saved;
}

export async function deleteVehicle(id: string, cascade = false) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.vehicles.deleteVehicle,
    {
      id,
      ...(cascade ? { cascade: true } : {}),
    },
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
  technicianId?: string;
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
        : publicIdWith("ROI");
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
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
): Promise<RepairOrderRecord> {
  const publicId = editing?.publicId ?? publicIdWith("ROR");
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
    technicianId: payload.technicianId,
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
    { ...args, expectedVersion: editing?.version },
  );
  return saved;
}

export async function deleteRepairOrder(
  id: string,
) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.repairOrders.deleteRepairOrder,
    { id },
  );
  return saved;
}

export async function updateRepairOrderStatus(
  record: { publicId: string; version?: number },
  status: Exclude<RepairOrderStatus, "completed" | "invoiced">,
) {
  const saved = await rpcMutation<RepairOrderRecord>(
    api.repairOrders.updateRepairOrderStatus,
    { id: record.publicId, status, expectedVersion: record.version },
  );
  return saved;
}

export async function completeRepairOrder(id: string, version: number) {
  const saved = await rpcMutation<RepairOrderRecord>(
    api.repairOrders.completeRepairOrder,
    { id, expectedVersion: version },
  );
  return saved;
}

// ── Vehicle check-in log ────────────────────────────────────────────

export type CheckInEntryType = EnumValue<typeof CHECK_IN_ENTRY_TYPES>;

/** A vehicle in or out of the yard (VCI-), as checkInLog.listEntries returns it. */
export type CheckInEntry = {
  id: string;
  publicId: string;
  vehiclePlate: string;
  vehiclePublicId?: string | null;
  customerPublicId?: string | null;
  entryType: CheckInEntryType;
  checkedInAt: number;
  checkedOutAt?: number | null;
  relatedEntityType?: string | null;
  relatedPublicId?: string | null;
  notes?: string | null;
  version: number;
};

/** A walk-in, or an entry a repair order did not open on its own. */
export async function addCheckInEntry(entry: { vehiclePlate: string; entryType: CheckInEntryType; notes?: string }) {
  const saved = await rpcMutation(api.checkInLog.addEntry, {
    ...stripUndefined(entry),
  });
  return saved;
}

/** Records the vehicle's departure. */
export async function closeCheckInEntry(id: string, version: number) {
  const saved = await rpcMutation(api.checkInLog.closeEntry, { id, expectedVersion: version });
  return saved;
}

export async function deleteCheckInEntry(id: string) {
  const saved = await rpcMutation(api.checkInLog.deleteEntry, { id });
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
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
): Promise<VehicleSalesListingRecord> {
  const publicId = editing?.publicId ?? publicIdWith("VSL");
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
    { ...args, expectedVersion: editing?.version },
  );
  return saved;
}

export async function deleteVehicleSalesListing(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.vehicleSalesListings.deleteVehicleSalesListing,
    { id },
  );
  return saved;
}

export async function updateVehicleSalesListingStatus(
  record: { publicId: string; version?: number },
  listingStatus: Exclude<VehicleSalesListingStatus, "sold">,
) {
  const saved = await rpcMutation<VehicleSalesListingRecord>(
    api.vehicleSalesListings.updateVehicleSalesListingStatus,
    { id: record.publicId, listingStatus, expectedVersion: record.version },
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
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
): Promise<RentalAgreementRecord> {
  const publicId = editing?.publicId ?? publicIdWith("RNT");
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
    { ...args, expectedVersion: editing?.version },
  );
  return saved;
}

export async function deleteRentalAgreement(id: string) {
  const saved = await rpcMutation<{ success: boolean }>(
    api.rentalAgreements.deleteRentalAgreement,
    { id },
  );
  return saved;
}

export async function updateRentalAgreementStatus(
  record: { publicId: string; version?: number },
  agreementStatus: Exclude<RentalAgreementStatus, "completed">,
) {
  const saved = await rpcMutation<RentalAgreementRecord>(
    api.rentalAgreements.updateRentalAgreementStatus,
    { id: record.publicId, agreementStatus, expectedVersion: record.version },
  );
  return saved;
}
