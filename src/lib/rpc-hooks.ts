// TanStack Query bindings for organization/user scoped Worker RPC transport.
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { UseMutationOptions, UseQueryOptions } from "@tanstack/react-query";
import { useAuth } from "@/context/AuthContext";
import {
  createClientMutationId,
  rpcMutation,
  rpcQuery,
} from "@/lib/rpc-client";

export { createClientMutationId };

type RpcArgs = Record<string, unknown>;
export type RpcCacheScope = "organization" | "user";

export function rpcQueryKey(
  fnRef: unknown,
  organizationId: string | null | undefined,
  args?: RpcArgs,
) {
  return [
    "rpc",
    "org",
    organizationId ?? "none",
    String(fnRef),
    args ?? {},
  ] as const;
}

export function rpcUserQueryKey(
  fnRef: unknown,
  userId: string | null | undefined,
  args?: RpcArgs,
) {
  return ["rpc", "user", userId ?? "none", String(fnRef), args ?? {}] as const;
}

type RpcQueryOptions<TData> = Omit<
  UseQueryOptions<TData, Error, TData, readonly unknown[]>,
  "queryKey" | "queryFn"
> & {
  /** Organization is the default; preferences and personal feeds use user. */
  rpcScope?: RpcCacheScope;
};

export function useRpcQuery<TData = unknown>(
  fnRef: unknown,
  args: RpcArgs = {},
  options: RpcQueryOptions<TData> = {},
) {
  const { authResolution, activeOrganizationId, user } = useAuth();
  const isAuthenticated = authResolution === "authenticated";
  const userId = user?.baUserId ?? null;
  const { rpcScope = "organization", ...queryOptions } = options;
  const queryKey = rpcScope === "user"
    ? rpcUserQueryKey(fnRef, userId, args)
    : rpcQueryKey(fnRef, activeOrganizationId, args);

  return useQuery<TData, Error, TData, readonly unknown[]>({
    ...queryOptions,
    queryKey,
    queryFn: ({ signal }) =>
      rpcQuery<TData>(fnRef, args, {
        organizationId: rpcScope === "organization" ? activeOrganizationId : null,
        userId,
        signal,
      }),
    enabled:
      (queryOptions.enabled ?? true) &&
      isAuthenticated &&
      (rpcScope === "user" ? Boolean(userId) : Boolean(activeOrganizationId)),
  });
}

type RpcMutationOptions<TData, TVars extends RpcArgs> = Omit<
  UseMutationOptions<TData, Error, TVars>,
  "mutationFn"
> & {
  invalidates?: readonly unknown[];
  rpcScope?: RpcCacheScope;
};

export function useRpcMutation<
  TData = unknown,
  TVars extends RpcArgs = RpcArgs,
>(fnRef: unknown, options: RpcMutationOptions<TData, TVars> = {}) {
  const { invalidates, rpcScope = "organization", ...mutationOptions } = options;
  const queryClient = useQueryClient();
  const { activeOrganizationId, user } = useAuth();
  const userId = user?.baUserId ?? null;

  const mutation = useMutation<TData, Error, TVars>({
    ...mutationOptions,
    mutationFn: (vars) =>
      rpcMutation<TData>(fnRef, vars, {
        organizationId: rpcScope === "organization" ? activeOrganizationId : null,
        userId,
      }),
    onSettled: async (...settledArgs) => {
      const scopePrefix = rpcScope === "user"
        ? ["rpc", "user", userId ?? "none"]
        : ["rpc", "org", activeOrganizationId ?? "none"];
      await Promise.all(
        (invalidates ?? []).map((name) =>
          queryClient.invalidateQueries({
            queryKey: [...scopePrefix, String(name)],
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
