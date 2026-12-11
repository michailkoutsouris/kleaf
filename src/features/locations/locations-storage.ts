// Locations domain — client storage functions (server-authoritative writes via
// rpcMutation + fresh clientMutationId; reads via
// useRpcQuery(api.locations.listLocations) on the pages).
import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { LOCATION_TYPES } from "@/shared/vocabularies";
import { api, type RpcResult } from "@/lib/rpc-api";

export type LocationType = EnumValue<typeof LOCATION_TYPES>;

/** A location as locations.listLocations returns it. */
export type LocationRecord = RpcResult<"locations.listLocations">[number];

export interface LocationSavePayload {
  /** An edit: the version the record was opened at. */
  version?: number;
  id?: string | null;
  name: string;
  code?: string | null;
  type?: LocationType;
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  region?: string | null;
  country?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  /** true makes this the default location (the default is never unset directly). */
  isDefault?: boolean;
}


export async function saveLocation(
  payload: LocationSavePayload,
) {
  const saved = await rpcMutation(
    api.locations.upsertLocation,
    {
      id: payload.id ?? undefined,
      name: payload.name,
      code: payload.code,
      type: payload.type,
      address: payload.address,
      city: payload.city,
      postalCode: payload.postalCode,
      region: payload.region,
      country: payload.country,
      phone: payload.phone,
      email: payload.email,
      notes: payload.notes,
      isDefault: payload.isDefault,
      ...(payload.version != null ? { expectedVersion: payload.version } : {}),
    },
  );
  return saved;
}

export async function deleteLocation(
  id: string,
  options: { cascade?: boolean } = {},
): Promise<{ success: boolean }> {
  const result = await rpcMutation(
    api.locations.deleteLocation,
    {
      id,
      cascade: options.cascade,
    },
  );
  return result;
}
