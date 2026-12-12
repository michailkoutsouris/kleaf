import { rpcMutation } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcResult } from "@/lib/rpc-api";

export type ShiftRecord = RpcResult<"shifts.listShifts">[number];

export type ShiftSavePayload = RpcArgs<"shifts.upsertShift">;

export const saveShift = (payload: ShiftSavePayload): Promise<ShiftRecord> => rpcMutation(api.shifts.upsertShift, payload);

export async function deleteShift(id: string, options: { cascade?: boolean } = {}): Promise<void> {
  await rpcMutation(api.shifts.deleteShift, { id, ...options });
}
