// TanStack Query bindings for the RPC transport. There is no sign-in: every
// call runs as the fixed local owner, so a query is keyed by its RPC and args.
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UseMutationOptions, UseQueryOptions } from "@tanstack/react-query";
import {
  createClientMutationId,
  rpcMutation,
  rpcQuery,
} from "@/lib/rpc-client";

export { createClientMutationId };

type RpcArgs = Record<string, unknown>;

export function rpcQueryKey(fnRef: unknown, args?: RpcArgs) {
  return ["rpc", String(fnRef), args ?? {}] as const;
}

type RpcQueryOptions<TData> = Omit<
  UseQueryOptions<TData, Error, TData, readonly unknown[]>,
  "queryKey" | "queryFn"
>;

export function useRpcQuery<TData = unknown>(
  fnRef: unknown,
  args: RpcArgs = {},
  options: RpcQueryOptions<TData> = {},
) {
  return useQuery<TData, Error, TData, readonly unknown[]>({
    ...options,
    queryKey: rpcQueryKey(fnRef, args),
    queryFn: ({ signal }) => rpcQuery<TData>(fnRef, args, { signal }),
  });
}

type RpcMutationOptions<TData, TVars extends RpcArgs> = Omit<
  UseMutationOptions<TData, Error, TVars>,
  "mutationFn"
> & {
  invalidates?: readonly unknown[];
};

export function useRpcMutation<
  TData = unknown,
  TVars extends RpcArgs = RpcArgs,
>(fnRef: unknown, options: RpcMutationOptions<TData, TVars> = {}) {
  const { invalidates, ...mutationOptions } = options;
  const queryClient = useQueryClient();

  const mutation = useMutation<TData, Error, TVars>({
    ...mutationOptions,
    mutationFn: (vars) => rpcMutation<TData>(fnRef, vars),
    onSettled: async (...settledArgs) => {
      await Promise.all(
        (invalidates ?? []).map((name) =>
          queryClient.invalidateQueries({
            queryKey: ["rpc", String(name)],
          }),
        ),
      );
      return (
        mutationOptions.onSettled as
          | ((...a: typeof settledArgs) => unknown)
          | undefined
      )?.(...settledArgs);
    },
  });

  const withClientMutationId = useCallback(
    (vars: TVars): TVars =>
      typeof vars.clientMutationId === "string" && vars.clientMutationId
        ? vars
        : { ...vars, clientMutationId: createClientMutationId() },
    [],
  );

  const { mutate: baseMutate, mutateAsync: baseMutateAsync } = mutation;
  const mutate = useCallback<typeof baseMutate>(
    (vars, opts) => baseMutate(withClientMutationId(vars), opts),
    [baseMutate, withClientMutationId],
  );
  const mutateAsync = useCallback<typeof baseMutateAsync>(
    (vars, opts) => baseMutateAsync(withClientMutationId(vars), opts),
    [baseMutateAsync, withClientMutationId],
  );

  return { ...mutation, mutate, mutateAsync };
}
