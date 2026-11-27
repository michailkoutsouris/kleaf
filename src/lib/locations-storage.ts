// Locations domain — client storage functions (server-authoritative writes via
// rpcMutation + fresh clientMutationId, then invalidateRpc; reads via
// useRpcQuery(api.locations.listLocations) on the pages).
import { rpcApi, rpcMutation, createClientMutationId } from "@/lib/rpc-client";
import { invalidateRpc, upsertRpcListRow } from "@/lib/query-client";

export type LocationType =
  | "warehouse"
  | "store"
  | "office"
  | "garage"
  | "site"
  | "other";

export const LOCATION_TYPES: LocationType[] = [
  "warehouse",
  "store",
  "office",
  "garage",
  "site",
  "other",
];

export interface LocationRecord {
  /** The version this record was loaded at: a save on an older one is refused. */
  version?: number;
  id: string;
  publicId: string;
  name: string;
  code: string | null;
  type: LocationType | string;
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

const LOCATION_QUERIES = [rpcApi.locations.listLocations];

export async function saveLocation(
  payload: LocationSavePayload,
): Promise<LocationRecord> {
  const saved = await rpcMutation<LocationRecord>(
    rpcApi.locations.upsertLocation,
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
  // In the list at once: a picker given the new id before the refetch would
  // otherwise find no option for it, and the Select clears it.
  upsertRpcListRow(rpcApi.locations.listLocations, saved);
  invalidateRpc(LOCATION_QUERIES);
  return saved;
}

export async function deleteLocation(
  id: string,
  options: { cascade?: boolean } = {},
): Promise<{ success: boolean }> {
  const result = await rpcMutation<{ success: boolean }>(
    rpcApi.locations.deleteLocation,
    {
      id,
      cascade: options.cascade,
      clientMutationId: createClientMutationId(),
    },
  );
  invalidateRpc(LOCATION_QUERIES);
  return result;
}
