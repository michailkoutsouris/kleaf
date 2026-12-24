import { rpcMutation } from "@/lib/rpc-client";
import type { CheckInEntryType, ListingStatus, RentalStatus, RepairOrderStatus } from "@/shared/vocabularies";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";


export type VehicleRecord = RpcResult<"vehicles.listVehicles">[number];


/** A repair order with its lines, as repairOrders.listRepairOrders returns it. */
export type RepairOrderRecord = RpcResult<"repairOrders.listRepairOrders">[number];

export type VehicleSalesListingRecord = RpcResult<"vehicleSalesListings.listVehicleSalesListings">[number];

export type RentalAgreementRecord = RpcResult<"rentalAgreements.listRentalAgreements">[number];

/** What a vehicle form saves; the id and version come from `editing`. */
type VehicleSavePayload = RpcArgs<"vehicles.upsertVehicle">;

export async function saveVehicle(
  payload: VehicleSavePayload,
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
) {
  return rpcMutation(api.vehicles.upsertVehicle, {
    ...payload,
    id: editing?.publicId,
    expectedVersion: editing?.version,
  });
}

export async function deleteVehicle(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.vehicles.deleteVehicle,
    { id, ...options },
  );
  return saved;
}

type RepairOrderLine = NonNullable<RpcArgs<"repairOrders.upsertRepairOrder">["items"]>[number];

type RepairOrderSavePayload = RpcArgs<"repairOrders.upsertRepairOrder"> & {
  /** A line keeps its `id` unless an earlier line took it; a new line goes without one (the service names it). */
  items: RepairOrderLine[];
};

export async function saveRepairOrder(
  payload: RepairOrderSavePayload,
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
) {
  const usedIds = new Set<string>();
  const items = payload.items.map((line) => {
    const kept = line.id;
    const lineId = kept && !usedIds.has(kept) ? kept : undefined;
    if (lineId) usedIds.add(lineId);
    return { ...line, id: lineId, discountAmount: line.discountAmount ?? 0 };
  });
  return rpcMutation(api.repairOrders.upsertRepairOrder, {
    ...payload,
    items,
    id: editing?.publicId,
    expectedVersion: editing?.version,
  });
}

export async function deleteRepairOrder(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.repairOrders.deleteRepairOrder,
    { id, ...options },
  );
  return saved;
}

export async function updateRepairOrderStatus(
  record: { publicId: string; version?: number },
  status: RepairOrderStatus,
) {
  const saved = await rpcMutation(
    api.repairOrders.updateRepairOrderStatus,
    { id: record.publicId, status, expectedVersion: record.version },
  );
  return saved;
}

export async function completeRepairOrder(id: string, version: number) {
  const saved = await rpcMutation(
    api.repairOrders.completeRepairOrder,
    { id, expectedVersion: version },
  );
  return saved;
}


/** What a staff member worked on a repair order in one day (JHR-), as repairOrders.listJobHours returns it. */
export type JobHoursRecord = RpcResult<"repairOrders.listJobHours">[number];

export const saveJobHours = (payload: RpcArgs<"repairOrders.upsertJobHours">) => rpcMutation(api.repairOrders.upsertJobHours, payload);

export const deleteJobHours = (id: string, options: { cascade?: boolean } = {}) => rpcMutation(api.repairOrders.deleteJobHours, { id, ...options });

/** A vehicle in or out of the yard (VCI-), as checkInLog.listEntries returns it. */
export type CheckInEntry = RpcResult<"checkInLog.listEntries">[number];

/** A walk-in, or an entry a repair order did not open on its own. */
export async function addCheckInEntry(entry: { vehiclePlate: string; entryType: CheckInEntryType; notes?: string }) {
  return rpcMutation(api.checkInLog.addEntry, entry);
}

/** Records the vehicle's departure. */
export async function closeCheckInEntry(id: string, version: number) {
  const saved = await rpcMutation(api.checkInLog.closeEntry, { id, expectedVersion: version });
  return saved;
}

export async function deleteCheckInEntry(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(api.checkInLog.deleteEntry, { id, ...options });
  return saved;
}


type VehicleSalesListingSavePayload = RpcArgs<"vehicleSalesListings.upsertVehicleSalesListing">;

export async function saveVehicleSalesListing(
  payload: VehicleSalesListingSavePayload,
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
) {
  return rpcMutation(api.vehicleSalesListings.upsertVehicleSalesListing, {
    ...payload,
    id: editing?.publicId,
    expectedVersion: editing?.version,
  });
}

export async function deleteVehicleSalesListing(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.vehicleSalesListings.deleteVehicleSalesListing,
    { id, ...options },
  );
  return saved;
}

export async function updateVehicleSalesListingStatus(
  record: { publicId: string; version?: number },
  listingStatus: ListingStatus,
) {
  const saved = await rpcMutation(
    api.vehicleSalesListings.updateVehicleSalesListingStatus,
    { id: record.publicId, listingStatus, expectedVersion: record.version },
  );
  return saved;
}

type RentalAgreementSavePayload = RpcArgs<"rentalAgreements.upsertRentalAgreement">;

export async function saveRentalAgreement(
  payload: RentalAgreementSavePayload,
  /** The record being edited (none: a new one); its version guards the save. */
  editing?: { publicId: string; version?: number },
) {
  return rpcMutation(api.rentalAgreements.upsertRentalAgreement, {
    ...payload,
    id: editing?.publicId,
    expectedVersion: editing?.version,
  });
}

export async function deleteRentalAgreement(id: string, options: { cascade?: boolean } = {}) {
  const saved = await rpcMutation(
    api.rentalAgreements.deleteRentalAgreement,
    { id, ...options },
  );
  return saved;
}

export async function updateRentalAgreementStatus(
  record: { publicId: string; version?: number },
  agreementStatus: RentalStatus,
) {
  const saved = await rpcMutation(
    api.rentalAgreements.updateRentalAgreementStatus,
    { id: record.publicId, agreementStatus, expectedVersion: record.version },
  );
  return saved;
}
