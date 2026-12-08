// Worked shifts: server-authoritative writes (rpcMutation with a fresh client
// mutation id per submit). The Staff page reads them with
// useRpcQuery(api.shifts.listShifts, { from, to }).
import { createClientMutationId, rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

export interface ShiftRecord {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string;
  personnelId: string;
  personName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  hours: number;
  notes: string | null;
}

export interface ShiftSavePayload {
  /** An edit: the version the record was opened at. */
  version?: number;
  /** Set when editing an existing shift. */
  id?: string;
  personnelId: string;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  notes?: string;
}


export async function saveShift({ version, ...payload }: ShiftSavePayload): Promise<ShiftRecord> {
  const saved = await rpcMutation<ShiftRecord>(api.shifts.upsertShift, {
    ...payload,
    ...(version != null ? { expectedVersion: version } : {}),
    clientMutationId: createClientMutationId(),
  });
  return saved;
}

export async function deleteShift(id: string): Promise<void> {
  await rpcMutation(api.shifts.deleteShift, { id, clientMutationId: createClientMutationId() });
}
