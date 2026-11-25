// Worked shifts: server-authoritative writes (rpcMutation with a fresh client
// mutation id per submit, then invalidateRpc). The Staff page reads them with
// useRpcQuery(api.shifts.listShifts, { from, to }).
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";

export interface ShiftRecord {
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

export async function saveShift(payload: ShiftSavePayload): Promise<ShiftRecord> {
  const saved = await rpcMutation<ShiftRecord>(rpcApi.shifts.upsertShift, {
    ...payload,
    clientMutationId: createClientMutationId(),
  });
  invalidateRpc(SHIFT_RPC_QUERIES);
  return saved;
}

export async function deleteShift(id: string): Promise<void> {
  await rpcMutation(rpcApi.shifts.deleteShift, { id, clientMutationId: createClientMutationId() });
  invalidateRpc(SHIFT_RPC_QUERIES);
}
