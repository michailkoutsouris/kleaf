// Time off and one-off working hours for some staff or everyone:
// server-authoritative writes (rpcMutation, a fresh client mutation id per
// submit). The schedule and the Appointments settings read them with
// useRpcQuery(api.staffAvailability.listStaffAvailability, {}).
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import type { StaffAvailability } from "@/shared/schedule";

export interface StaffAvailabilityRecord extends StaffAvailability {
  id: string;
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
}

export type StaffAvailabilitySavePayload = Omit<StaffAvailability, "id"> & {
  /** Set when editing an existing entry. */
  id?: string;
  /** An edit: the version the record was opened at. */
  version?: number;
};

export async function saveStaffAvailability({ version, ...payload }: StaffAvailabilitySavePayload): Promise<StaffAvailabilityRecord> {
  return rpcMutation<StaffAvailabilityRecord>(api.staffAvailability.upsertStaffAvailability, {
    ...payload,
    ...(version != null ? { expectedVersion: version } : {}),
  });
}

export async function deleteStaffAvailability(id: string, version?: number): Promise<void> {
  await rpcMutation(api.staffAvailability.deleteStaffAvailability, { id, ...(version != null ? { expectedVersion: version } : {}) });
}

/** An appointment still to come that some time off would fall on. */
export interface OverlappingAppointment {
  id: string;
  personnelId: string | null;
  customerName: string | null;
  scheduledStart: string;
  scheduledEnd: string | null;
}

/** The appointments an entry, not saved yet, would fall on (the service decides): the dialog warns before saving. */
export async function listOverlappingAppointments(entry: Omit<StaffAvailabilitySavePayload, "id" | "version">): Promise<OverlappingAppointment[]> {
  return rpcQuery<OverlappingAppointment[]>(api.staffAvailability.listOverlappingAppointments, entry);
}
