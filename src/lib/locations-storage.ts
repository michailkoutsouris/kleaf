// Locations domain — client storage functions (server-authoritative writes via
// rpcMutation + fresh clientMutationId; reads via
// useRpcQuery(api.locations.listLocations) on the pages).
import { rpcMutation, createClientMutationId } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { LOCATION_TYPES } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";

export type LocationType = EnumValue<typeof LOCATION_TYPES>;

export interface LocationRecord {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string;
  publicId: string;
  name: string;
  code: string | null;
  type: LocationType;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  region: string | null;
  country: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  isDefault: boolean | null;
  isActive: boolean | null;
  createdAt: number;
  updatedAt: number | null;
}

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
): Promise<LocationRecord> {
  const saved = await rpcMutation<LocationRecord>(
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
      clientMutationId: createClientMutationId(),
    },
  );
  return saved;
}

export async function deleteLocation(
  id: string,
  options: { cascade?: boolean } = {},
): Promise<{ success: boolean }> {
  const result = await rpcMutation<{ success: boolean }>(
    api.locations.deleteLocation,
    {
      id,
      cascade: options.cascade,
      clientMutationId: createClientMutationId(),
    },
  );
  return result;
}
