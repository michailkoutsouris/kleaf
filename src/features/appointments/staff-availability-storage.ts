// Time off and one-off working hours for some staff or everyone.
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";
import type { StaffAvailability } from "@/shared/schedule";

export type StaffAvailabilityRecord = RpcResult<"staffAvailability.listStaffAvailability">[number];

export type StaffAvailabilitySavePayload = RpcArgs<"staffAvailability.upsertStaffAvailability">;

export const saveStaffAvailability = (payload: StaffAvailabilitySavePayload): Promise<StaffAvailabilityRecord> =>
  rpcMutation(api.staffAvailability.upsertStaffAvailability, payload);

export async function deleteStaffAvailability(
  id: string,
  options: { expectedVersion?: number; cascade?: boolean } = {},
): Promise<void> {
  await rpcMutation(api.staffAvailability.deleteStaffAvailability, { id, ...options });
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
export async function listOverlappingAppointments(entry: Omit<StaffAvailability, "id">): Promise<OverlappingAppointment[]> {
  return rpcQuery(api.staffAvailability.listOverlappingAppointments, entry);
}
