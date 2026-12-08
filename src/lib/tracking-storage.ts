// Client data layer for serial/lot tracking registers. Reads go through
// useRpcQuery(api.tracking.*) in components; the only write is the serial
// metadata edit (warranty/notes).
import { createClientMutationId, rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";

export type SerialStatus = "in_stock" | "sold" | "consumed" | "removed";

export interface SerialRecord {
  id: string; // SER-
  itemId: string;
  serialNumber: string;
  status: SerialStatus;
  receivedAt: number;
  sourceType: string | null;
  sourceId: string | null;
  soldAt: number | null;
  soldRefType: string | null;
  soldRefId: string | null;
  warrantyMonths: number | null;
  warrantyUntil: string | null;
  warrantyActive: boolean | null;
  notes: string | null;
}

export interface LotRecord {
  id: string; // LTN-
  itemId: string;
  lotNumber: string;
  expiryDate: string | null;
  quantityReceived: number;
  quantityRemaining: number;
  receivedAt: number;
  sourceType: string | null;
  sourceId: string | null;
  notes: string | null;
}

export interface SerialLookupMatch extends SerialRecord {
  itemName: string;
  sku: string;
}

export async function lookupSerial(serialNumber: string): Promise<{ found: boolean; matches: SerialLookupMatch[] }> {
  return rpcQuery<{ found: boolean; matches: SerialLookupMatch[] }>(api.tracking.lookupSerial, { serialNumber });
}

export async function updateSerial(
  id: string,
  patch: { warrantyMonths?: number | null; warrantyUntil?: string | null; notes?: string | null },
): Promise<SerialRecord> {
  const saved = await rpcMutation<SerialRecord>(api.tracking.updateSerial, {
    id,
    ...patch,
    clientMutationId: createClientMutationId(),
  });
  return saved;
}
