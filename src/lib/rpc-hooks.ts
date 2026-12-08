// TanStack Query bindings for the RPC transport. There is no sign-in: every
// call runs as the fixed local owner, so a query is keyed by its RPC and args.
import { useQuery } from "@tanstack/react-query";
import type { UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import { rpcQueryKey } from "@/lib/query-client";
import { rpcQuery } from "@/lib/rpc-client";
import type { RpcName, RpcResult } from "@/lib/rpc-api";

type RpcArgs = Record<string, unknown>;

type RpcQueryOptions<TData> = Omit<
  UseQueryOptions<TData, Error, TData, readonly unknown[]>,
  "queryKey" | "queryFn"
>;

/** A read through TanStack Query; `data` is typed by the RPC's handler unless a type is given. */
export function useRpcQuery<N extends RpcName>(
  name: N,
  args?: RpcArgs,
  options?: RpcQueryOptions<RpcResult<N>>,
): UseQueryResult<RpcResult<N>, Error>;
export function useRpcQuery<TData>(name: RpcName, args?: RpcArgs, options?: RpcQueryOptions<TData>): UseQueryResult<TData, Error>;
export function useRpcQuery(name: RpcName, args: RpcArgs = {}, options: RpcQueryOptions<unknown> = {}) {
  return useQuery<unknown, Error, unknown, readonly unknown[]>({
    ...options,
    queryKey: rpcQueryKey(name, args),
    queryFn: ({ signal }) => rpcQuery<unknown>(name, args, { signal }),
  });
}
