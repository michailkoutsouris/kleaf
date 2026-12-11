// Transport to the local service (`/api/rpc/:name`): the desktop shell serves
// it to the window; in development the dev adapter does. There is no sign-in.
import { desktop } from "@/lib/desktop";
import { refreshAfterChange } from "@/lib/query-client";
import type { RpcName, RpcResult } from "@/lib/rpc-api";
import { isErrorCode, type ErrorBody, type ErrorCode, type VersionConflictDetails } from "@/shared/errors";
import type { TranslationParams } from "@/shared/i18n-core";
import { changeKindOf } from "@/shared/rpc-catalogue";

/** A failed call: the service's error body (src/shared/errors.ts). Word it with errorText (src/lib/errors.ts). */
export class RpcError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;
  readonly key?: string;
  readonly params?: TranslationParams;

  constructor(body: ErrorBody) {
    super(body.message);
    this.name = "RpcError";
    this.status = body.status;
    this.code = body.code;
    this.details = body.details;
    this.key = body.key;
    this.params = body.params;
  }
}

/** An RPC's arguments: any plain object (the service validates it). */
export type RpcArgs = object;

export type RpcRequestOptions = {
  signal?: AbortSignal;
};

/** A write the service refused with VERSION_CONFLICT: what it sent, and the record's version now. */
export type VersionConflict = {
  rpcName: RpcName;
  draft: Record<string, unknown>;
  details: VersionConflictDetails;
};

const conflictListeners = new Set<(conflict: VersionConflict) => void>();

/** Hears every write refused with VERSION_CONFLICT (the conflict dialog); returns what stops it. */
export function onVersionConflict(listener: (conflict: VersionConflict) => void) {
  conflictListeners.add(listener);
  return () => void conflictListeners.delete(listener);
}

/** A write's idempotency key; rpcMutation draws a fresh one for every call. */
export function createClientMutationId(): string {
  return crypto.randomUUID();
}

/** The error body the service sent; anything else (no JSON, no known code) is an internal error. */
async function readErrorBody(response: Response): Promise<ErrorBody> {
  const body = (await response.json().catch(() => null)) as Partial<ErrorBody> | null;
  return body && isErrorCode(body.code) && typeof body.message === "string"
    ? { ...body, status: response.status, code: body.code, message: body.message }
    : { status: response.status, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." };
}

async function send(name: RpcName, args: RpcArgs, options: RpcRequestOptions) {
  try {
    return await fetch(`/api/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(args ?? {}),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new RpcError({ status: 0, code: "SERVICE_UNREACHABLE", message: "The local service did not answer." });
  }
}

async function rpcCall<T>(
  name: RpcName,
  args: RpcArgs = {},
  options: RpcRequestOptions = {},
  mutation = false,
): Promise<T> {
  const response = await send(name, args, options);

  if (!response.ok) {
    const rpcError = new RpcError(await readErrorBody(response));
    if (mutation && rpcError.code === "VERSION_CONFLICT") {
      const conflict = { rpcName: name, draft: { ...args } as Record<string, unknown>, details: rpcError.details as VersionConflictDetails };
      for (const listener of conflictListeners) listener(conflict);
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
