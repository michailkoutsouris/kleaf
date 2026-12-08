// The window's names for the local service's RPCs, built from the one
// catalogue (src/shared/rpc-catalogue.ts): `api.<module>.<function>` is the
// dotted name the transport (rpc-client.ts) POSTs to `/api/rpc/<name>`. A name
// the catalogue does not list does not compile.
import { RPC_CATALOGUE, type RpcFunction, type RpcModule, type RpcName } from "@/shared/rpc-catalogue";

export type { RpcName };

type Api = { [M in RpcModule]: { [F in RpcFunction<M>]: `${M}.${F}` } };

export const api = Object.fromEntries(
  Object.entries(RPC_CATALOGUE).map(([module, { rpcs }]) => [
    module,
    Object.fromEntries(Object.keys(rpcs).map((fn) => [fn, `${module}.${fn}`])),
  ]),
) as Api;
