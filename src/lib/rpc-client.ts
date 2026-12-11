// Transport to the local service (`/api/rpc/:name`): the desktop shell serves
// it to the window; in development the dev adapter does. There is no sign-in.
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { refreshAfterChange } from "@/lib/query-client";
import type { RpcName, RpcResult } from "@/lib/rpc-api";
import { changeKindOf } from "@/shared/rpc-catalogue";

export type RpcErrorBody = {
  code?: string;
  message?: string;
  details?: unknown;
};

export class RpcError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(input: { status: number; code: string; message: string; details?: unknown }) {
    super(input.message);
    this.name = "RpcError";
    this.status = input.status;
    this.code = input.code;
    this.details = input.details;
  }
}

/** An RPC's arguments: any plain object (the service validates it). */
export type RpcArgs = object;

export type RpcRequestOptions = {
  signal?: AbortSignal;
};

export type RpcVersionConflictDetail = {
  rpcName: RpcName;
  draft: Record<string, unknown>;
  error: RpcError;
};

/** A write's idempotency key; rpcMutation draws a fresh one for every call. */
export function createClientMutationId(): string {
  return crypto.randomUUID();
}

async function readErrorBody(response: Response): Promise<RpcErrorBody> {
  try {
    return (await response.json()) as RpcErrorBody;
  } catch {
    return {};
  }
}

async function rpcCall<T>(
  name: RpcName,
  args: RpcArgs = {},
  options: RpcRequestOptions = {},
  mutation = false,
): Promise<T> {
  const response = await fetch(`/api/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args ?? {}),
    signal: options.signal,
  });

  if (!response.ok) {
    const body = await readErrorBody(response);
    const rpcError = new RpcError({
      status: response.status,
      code: body.code ?? "RPC_ERROR",
      message: body.message ?? `${t("Request failed")} (${response.status})`,
      details: body.details,
    });
    if (
      mutation &&
      rpcError.code === "VERSION_CONFLICT" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(
        new CustomEvent<RpcVersionConflictDetail>("kleaf:version-conflict", {
          detail: { rpcName: name, draft: { ...args } as Record<string, unknown>, error: rpcError },
        }),
      );
    }
    throw rpcError;
  }

  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

/** A read; its result is typed by the RPC's handler unless a type is given. */
export function rpcQuery<N extends RpcName>(name: N, args?: RpcArgs, options?: RpcRequestOptions): Promise<RpcResult<N>>;
export function rpcQuery<T>(name: RpcName, args?: RpcArgs, options?: RpcRequestOptions): Promise<T>;
export async function rpcQuery(name: RpcName, args: RpcArgs = {}, options: RpcRequestOptions = {}) {
  return rpcCall(name, args, options, false);
}

/**
 * Runs a write: the one write helper. It sends a fresh clientMutationId with
 * every call, so callers never pass one and a submit never replays another's
 * receipt. The desktop shell announces every commit to every window
 * (query-client.ts); the web dev build has no such push, so the write itself
 * applies the same refresh rule, also after a failure (a handler may commit
 * before it throws).
 */
export function rpcMutation<N extends RpcName>(name: N, args?: RpcArgs, options?: RpcRequestOptions): Promise<RpcResult<N>>;
export function rpcMutation<T>(name: RpcName, args?: RpcArgs, options?: RpcRequestOptions): Promise<T>;
export async function rpcMutation(name: RpcName, args: RpcArgs = {}, options: RpcRequestOptions = {}) {
  try {
    return await rpcCall(name, { ...args, clientMutationId: createClientMutationId() }, options, true);
  } finally {
    if (!desktop) refreshAfterChange(changeKindOf(name));
  }
}
