import { rpcMutation } from "@/lib/rpc-client";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

/** A day's takings on the dashboard: a register closure, as registerClosures.listRegisterClosures returns it. */
export interface DailySale {
  id: string;
  date: string;
  totalSales: number;
  currency: string | null;
}

type RegisterClosureMutationPayload = {
  id?: string;
  date: string;
  openingCash?: number;
  cashSales: number;
  cardSales: number;
  totalSales: number;
  closingCash: number;
  notes?: string;
  locationId?: string | null;
  /** The version an edited closure was opened at: a newer save from another window refuses this one. */
  version?: number;
};

export const saveRegisterClosure = async (
  payload: RegisterClosureMutationPayload,
): Promise<void> => {
  const closureId = payload.id ?? publicIdWith("RCL");
  await rpcMutation(api.registerClosures.upsertRegisterClosure, {
    id: closureId,
    date: payload.date,
    openingCash: payload.openingCash,
    cashSales: payload.cashSales,
    cardSales: payload.cardSales,
    totalSales: payload.totalSales,
    closingCash: payload.closingCash,
    notes: payload.notes,
    locationId: payload.locationId ?? undefined,
    expectedVersion: payload.id ? payload.version : undefined,
  });
};

export const deleteRegisterClosure = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.registerClosures.deleteRegisterClosure, { id, ...options });
};
