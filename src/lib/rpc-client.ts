// Transport to the local service (`/api/rpc/:name`): the desktop shell serves
// it to the window; in development the dev adapter does. There is no sign-in.
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";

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

export type RpcRequestOptions = {
  signal?: AbortSignal;
};

export type RpcVersionConflictDetail = {
  rpcName: string;
  draft: Record<string, unknown>;
  error: RpcError;
};

export const rpcApi = api;

/** Retries of one logical submit must reuse this value. */
export function createClientMutationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function rpcName(reference: unknown): string {
  if (typeof reference === "string" && reference.includes(".")) return reference;
  throw new Error(`Invalid RPC reference: ${String(reference)}`);
}

async function readErrorBody(response: Response): Promise<RpcErrorBody> {
  try {
    return (await response.json()) as RpcErrorBody;
  } catch {
    return {};
  }
}

async function rpcCall<T>(
  reference: unknown,
  args: Record<string, unknown> = {},
  options: RpcRequestOptions = {},
  mutation = false,
): Promise<T> {
  const name = rpcName(reference);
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
          detail: { rpcName: name, draft: { ...args }, error: rpcError },
        }),
      );
    }
    throw rpcError;
  }

  if (response.status === 204) return null as T;
  return (await response.json()) as T;
}

export async function rpcQuery<T = unknown>(
  reference: unknown,
  args: Record<string, unknown> = {},
  options: RpcRequestOptions = {},
) {
  return rpcCall<T>(reference, args, options, false);
}

export async function rpcMutation<T = unknown>(
  reference: unknown,
  args: Record<string, unknown> = {},
  options: RpcRequestOptions = {},
) {
  return rpcCall<T>(reference, args, options, true);
}
