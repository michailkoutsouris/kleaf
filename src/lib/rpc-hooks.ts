// TanStack Query bindings for the RPC transport. There is no sign-in: every
// call runs as the fixed local owner, so a query is keyed by its RPC and args.
import { useQuery } from "@tanstack/react-query";
import type { UseQueryOptions } from "@tanstack/react-query";
import { rpcQueryKey } from "@/lib/query-client";
import { rpcQuery } from "@/lib/rpc-client";
import type { RpcName } from "@/shared/rpc-catalogue";

type RpcArgs = Record<string, unknown>;

type RpcQueryOptions<TData> = Omit<
  UseQueryOptions<TData, Error, TData, readonly unknown[]>,
  "queryKey" | "queryFn"
>;

export function useRpcQuery<TData = unknown>(
  name: RpcName,
  args: RpcArgs = {},
  options: RpcQueryOptions<TData> = {},
) {
  return useQuery<TData, Error, TData, readonly unknown[]>({
    ...options,
    queryKey: rpcQueryKey(name, args),
    queryFn: ({ signal }) => rpcQuery<TData>(name, args, { signal }),
  });
}
