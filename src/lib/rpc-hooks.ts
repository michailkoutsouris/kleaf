// TanStack Query bindings for the RPC transport. There is no sign-in: every
// call runs as the fixed local owner, so a query is keyed by its RPC and args.
import { useQuery } from "@tanstack/react-query";
import type { UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import { rpcQueryKey } from "@/lib/query-client";
import { rpcQuery } from "@/lib/rpc-client";
import type { RpcArgs, RpcName, RpcResult } from "@/lib/rpc-api";

type RpcQueryOptions<TData> = Omit<
  UseQueryOptions<TData, Error, TData, readonly unknown[]>,
  "queryKey" | "queryFn"
>;

/** A read through TanStack Query; its arguments are typed by the RPC's schema and `data` by its handler. */
export function useRpcQuery<N extends RpcName>(
  name: N,
  args: RpcArgs<N> = {} as RpcArgs<N>,
  options: RpcQueryOptions<RpcResult<N>> = {},
): UseQueryResult<RpcResult<N>, Error> {
  return useQuery({
    ...options,
    queryKey: rpcQueryKey(name, args),
    queryFn: ({ signal }) => rpcQuery(name, args, { signal }),
  });
}
