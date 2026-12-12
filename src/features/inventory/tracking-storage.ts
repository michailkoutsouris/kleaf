// Client data layer for serial/lot tracking registers. Reads go through
// useRpcQuery(api.tracking.*) in components; the only write is the serial
// metadata edit (warranty/notes).
import { rpcQuery } from "@/lib/rpc-client";
import { api, type RpcResult } from "@/lib/rpc-api";

export type SerialLookupMatch = RpcResult<"tracking.lookupSerial">["matches"][number];

export async function lookupSerial(serialNumber: string) {
  return rpcQuery(api.tracking.lookupSerial, { serialNumber });
}

