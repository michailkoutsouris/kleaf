// Worked shifts: server-authoritative writes (rpcMutation with a fresh client
// mutation id per submit, then invalidateRpc). The Staff page reads them with
// useRpcQuery(api.shifts.listShifts, { from, to }).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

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

const SHIFT_RPC_QUERIES = [rpcApi.shifts.listShifts];

export async function saveShift({ version, ...payload }: ShiftSavePayload): Promise<ShiftRecord> {
  const saved = await rpcMutation<ShiftRecord>(rpcApi.shifts.upsertShift, {
    ...payload,
    ...(version != null ? { expectedVersion: version } : {}),
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SHIFT_RPC_QUERIES);
  return saved;
}

export async function deleteShift(id: string): Promise<void> {
  await rpcMutation(rpcApi.shifts.deleteShift, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(SHIFT_RPC_QUERIES);
}
