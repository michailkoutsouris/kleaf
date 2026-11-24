// HTTP transport to the lm-korvin Worker (`/api/rpc/:name`). Better Auth's
// cookie is the credential; organization identity is an independently verified
// request precondition, never an authorization token.
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import {
  DATABASE_CAPACITY_EXHAUSTED_CODE,
  isDatabaseCapacityOutageActive,
  markDatabaseCapacityOutage,
} from "@/lib/database-capacity";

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

export class RpcAuthUnavailableError extends RpcError {
  /** True only when the server confirmed that the cookie session is invalid. */
  readonly sessionExpired: boolean;

  constructor(message = t("Authentication is unavailable"), sessionExpired = false) {
    super({
      status: sessionExpired ? 401 : 0,
      code: sessionExpired ? "SESSION_EXPIRED" : "NETWORK_UNAVAILABLE",
      message,
      retryable: !sessionExpired,
    });
    this.name = "RpcAuthUnavailableError";
    this.sessionExpired = sessionExpired;
  }
}

export type RpcRequestOptions = {
  organizationId?: string | null;
  userId?: string | null;
  signal?: AbortSignal;
};

export type RpcVersionConflictDetail = {
  rpcName: string;
  draft: Record<string, unknown>;
  error: RpcError;
  organizationId: string | null;
};

type RpcScope = {
  organizationId: string | null;
  userId: string | null;
  generation: number;
};

let activeScope: RpcScope = {
  organizationId: null,
  userId: null,
  generation: 0,
};
const activeRequests = new Map<
  AbortController,
  { organizationId: string | null; userId: string | null }
>();

/**
 * Install the authenticated request scope. Changing either identity aborts all
 * old-scope requests so a late response cannot populate the new scope's UI.
 */
export function configureRpcScope(input: {
  organizationId?: string | null;
  userId?: string | null;
}): void {
  const organizationId = input.organizationId ?? null;
  const userId = input.userId ?? null;
  if (
    organizationId === activeScope.organizationId &&
    userId === activeScope.userId
  ) {
    return;
  }
  for (const controller of activeRequests.keys()) controller.abort("rpc_scope_changed");
  activeRequests.clear();
  activeScope = {
    organizationId,
    userId,
    generation: activeScope.generation + 1,
  };
}

/** Explicit name used by auth/session orchestration code. */
export const setRpcScopeContext = configureRpcScope;

/** Abort requests issued for an organization that is no longer active. */
export function abortRpcOrganizationScope(organizationId: string): void {
  for (const [controller, scope] of activeRequests) {
    if (scope.organizationId !== organizationId) continue;
    controller.abort("rpc_scope_changed");
    activeRequests.delete(controller);
  }
}

export function getRpcScope(): Readonly<RpcScope> {
  return activeScope;
}

export const getRpcScopeContext = getRpcScope;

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

function emitCursor(cursor: string, scope: RpcRequestOptions): void {
  if (typeof window === "undefined" || !/^\d+$/.test(cursor)) return;
  window.dispatchEvent(
    new CustomEvent("korvin:sync-cursor", {
      detail: {
        cursor,
        organizationId: scope.organizationId ?? null,
        userId: scope.userId ?? null,
      },
    }),
  );
}

async function rpcCall<T>(
  reference: unknown,
  args: Record<string, unknown> = {},
  options: RpcRequestOptions = {},
  mutation = false,
): Promise<T> {
  if (isDatabaseCapacityOutageActive()) {
    throw new RpcError({
      status: 503,
      code: DATABASE_CAPACITY_EXHAUSTED_CODE,
      message: t("The service is temporarily unavailable. Please try again later."),
      retryable: false,
      details: { service: "database", recovery: "health_probe" },
    });
  }

  if (mutation && typeof navigator !== "undefined" && !navigator.onLine) {
    throw new RpcError({
      status: 0,
      code: "OFFLINE_WRITE_DISABLED",
      message: t("Changes cannot be saved while offline."),
      retryable: true,
    });
  }

  const name = rpcName(reference);
  const requestId = createRequestId();
  const capturedGeneration = activeScope.generation;
  const organizationId = options.organizationId === undefined
    ? activeScope.organizationId
    : options.organizationId;
  const userId = options.userId === undefined ? activeScope.userId : options.userId;
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abortFromCaller();
  else options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  activeRequests.set(controller, { organizationId, userId });

  let response: Response;
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Korvin-Request-Id": requestId,
    };
    if (organizationId) headers["X-Korvin-Organization-Id"] = organizationId;
    response = await fetch(`${API_BASE}/rpc/${name}`, {
      method: "POST",
      headers,
      credentials: "include",
      body: JSON.stringify(args ?? {}),
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new RpcError({
        status: 0,
        code: "REQUEST_ABORTED",
        message: t("Request was cancelled because its session context changed."),
        retryable: true,
        requestId,
      });
    }
    if (!mutation) {
      throw new RpcAuthUnavailableError(t("Network request failed"), false);
    }
    throw new RpcError({
      status: 0,
      code: "NETWORK_UNAVAILABLE",
      message: error instanceof Error ? error.message : t("Network request failed"),
      retryable: true,
      requestId,
    });
  } finally {
    activeRequests.delete(controller);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }

  const responseOrganizationId = header(response, "X-Korvin-Organization-Id");
  if (
    capturedGeneration !== activeScope.generation ||
    (organizationId && responseOrganizationId && responseOrganizationId !== organizationId)
  ) {
    throw new RpcError({
      status: 409,
      code: "ORG_CONTEXT_CHANGED",
      message: t("The active organization changed while this request was running."),
      retryable: true,
      requestId: header(response, "X-Korvin-Request-Id") ?? requestId,
      details: { expectedOrganizationId: organizationId, responseOrganizationId },
    });
  }

  const syncCursor = header(response, "X-Korvin-Sync-Cursor");
  if (syncCursor) emitCursor(syncCursor, { organizationId, userId });

  if (response.status === 401) {
    throw new RpcAuthUnavailableError(t("Session expired"), true);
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
    if (rpcError.code === DATABASE_CAPACITY_EXHAUSTED_CODE) {
      markDatabaseCapacityOutage();
    }
    if (
      mutation &&
      rpcError.code === "VERSION_CONFLICT" &&
      typeof window !== "undefined"
    ) {
      window.dispatchEvent(
        new CustomEvent<RpcVersionConflictDetail>("korvin:version-conflict", {
          detail: {
            rpcName: name,
            draft: { ...args },
            error: rpcError,
            organizationId,
          },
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
