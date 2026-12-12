// The window's names for the local service's RPCs, built from the one
// catalogue (src/shared/rpc-catalogue.ts): `api.<module>.<function>` is the
// dotted name the transport (rpc-client.ts) POSTs to `/api/rpc/<name>`. A name
// the catalogue does not list does not compile.
import { RPC_CATALOGUE, type RpcFunction, type RpcModule, type RpcName } from "@/shared/rpc-catalogue";
// Types only: what each handler returns is the RPC's response type, and what
// each schema accepts is its argument type.
import type { RpcResult } from "../../service/src/routes/registry";
import type { RpcArgsOf } from "../../service/src/validation";

export type { RpcName, RpcResult };

/**
 * What the window sends to the RPC `name`: its schema's input; rpcMutation adds
 * the clientMutationId. A passthrough schema's open index signature is left
 * out, so only declared fields type-check (and `Omit` keeps them).
 */
export type RpcArgs<Name extends RpcName> = {
  [K in keyof RpcArgsOf<Name> as K extends "clientMutationId" ? never : string extends K ? never : K]: RpcArgsOf<Name>[K];
};

type Api = { [M in RpcModule]: { [F in RpcFunction<M>]: `${M}.${F}` } };

export const api = Object.fromEntries(
  Object.entries(RPC_CATALOGUE).map(([module, { rpcs }]) => [
    module,
    Object.fromEntries(Object.keys(rpcs).map((fn) => [fn, `${module}.${fn}`])),
  ]),
) as Api;
