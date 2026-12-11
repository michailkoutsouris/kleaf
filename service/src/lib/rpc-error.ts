import { interpolate, type TranslationParams } from "../../../src/shared/i18n-core";
import type { ErrorBody, ErrorCode } from "../../../src/shared/errors";

export type RpcErrorDetails = Record<string, unknown>;

/**
 * Every failure a caller sees (src/shared/errors.ts). `message` is English;
 * with `params` it is a template whose `{{slots}}` they fill, so the window
 * can translate the template and agents read the filled text.
 */
export class RpcError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: RpcErrorDetails;
  readonly key?: string;
  readonly params?: TranslationParams;

  constructor(args: {
    status: number;
    code: ErrorCode;
    message: string;
    details?: RpcErrorDetails;
    params?: TranslationParams;
    cause?: unknown;
  }) {
    super(interpolate(args.message, args.params), { cause: args.cause });
    this.name = "RpcError";
    this.status = args.status;
    this.code = args.code;
    this.details = args.details;
    if (args.params) {
      this.key = args.message;
      this.params = args.params;
    }
  }

  toJSON(): ErrorBody {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      details: this.details,
      ...(this.params ? { key: this.key, params: this.params } : {}),
    };
  }
}

/**
 * A handler's own refusal (a record not found, a rule the input breaks):
 * HTTP_ERROR with the status and message it gives.
 */
export class HttpError extends RpcError {
  constructor(status: number, message: string, params?: TranslationParams) {
    super({ status, code: "HTTP_ERROR", message, params });
    this.name = "HttpError";
  }
}

export function isRpcError(value: unknown): value is RpcError {
  return value instanceof RpcError;
}

/**
 * Any failure as an RpcError: an RpcError as it is, anything else as
 * INTERNAL_ERROR with the one user-facing wording (the window translates it),
 * its cause logged as "<where> failed".
 */
export function toRpcError(error: unknown, where: string): RpcError {
  if (isRpcError(error)) return error;
  console.error(`${where} failed:`, error);
  return new RpcError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again.", cause: error });
}
