// Transport to the local service (`/api/rpc/:name`): the desktop shell serves
// it to the window; in development the dev adapter does. There is no sign-in.
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";

const API_BASE = (import.meta.env.VITE_API_URL?.trim() || "/api").replace(/\/$/, "");
export const rpcApiBase = API_BASE;

export type RpcErrorBody = {
  status?: number;
  code?: string;
  message?: string;
  retryable?: boolean;
  requestId?: string;
  details?: unknown;
  error?: string | { code?: string; message?: string; details?: unknown };
};

export class RpcError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;
  readonly details?: unknown;

  constructor(input: {
    status: number;
    code: string;
    message: string;
    retryable?: boolean;
    requestId?: string;
    details?: unknown;
  }) {
    super(input.message);
    this.name = "RpcError";
    this.status = input.status;
    this.code = input.code;
    this.retryable = input.retryable ?? false;
    this.requestId = input.requestId ?? createRequestId();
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
export const isRpcConfigured = true;

/** Retries of one logical submit must reuse this value. */
export function createClientMutationId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function createRequestId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function rpcName(reference: unknown): string {
  if (typeof reference === "string" && reference.includes(".")) return reference;
  throw new Error(`Invalid RPC reference: ${String(reference)}`);
}

function header(response: Response, name: string): string | null {
  return response.headers?.get?.(name) ?? null;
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
  const requestId = createRequestId();

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Korvin-Request-Id": requestId },
      credentials: "include",
      body: JSON.stringify(args ?? {}),
      signal: options.signal,
    });
  } catch (error) {
    if (options.signal?.aborted) throw error; // the caller cancelled it
    throw new RpcError({
      status: 0,
      code: "NETWORK_UNAVAILABLE",
      message: error instanceof Error && mutation ? error.message : t("Network request failed"),
      retryable: true,
      requestId,
    });
  }

  if (!response.ok) {
    const body = await readErrorBody(response);
    const nested = typeof body.error === "object" ? body.error : undefined;
    const message =
      body.message ?? nested?.message ??
      (typeof body.error === "string" ? body.error : undefined) ??
      `${t("Request failed")} (${response.status})`;
    const rpcError = new RpcError({
      status: response.status,
      code: body.code ?? nested?.code ?? (response.status === 403 ? "FORBIDDEN" : "RPC_ERROR"),
      message,
      retryable:
        body.retryable ?? (response.status === 429 || response.status >= 500),
      requestId: body.requestId ?? header(response, "X-Korvin-Request-Id") ?? requestId,
      details: body.details ?? nested?.details,
    });
    if (
      mutation &&
      rpcError.code === "VERSION_CONFLICT" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(
        new CustomEvent<RpcVersionConflictDetail>("korvin:version-conflict", {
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
