import { interpolate, type TranslationParams } from "../../../src/shared/i18n-core";
import { InvalidPublicId } from "../../../src/shared/public-ids";
import type { ErrorBody, ErrorCode, ErrorDetails } from "../../../src/shared/errors";

export type RpcErrorArgs<C extends ErrorCode = ErrorCode> = {
  status: number;
  code: C;
  message: string;
  details?: ErrorDetails<C>;
  params?: TranslationParams;
  cause?: unknown;
};

/**
 * Every failure a caller sees (src/shared/errors.ts). `message` is English;
 * with `params` it is a template whose `{{slots}}` they fill, so the window
 * can translate the template and agents read the filled text.
 */
export class RpcError<C extends ErrorCode = ErrorCode> extends Error {
  readonly status: number;
  readonly code: C;
  readonly details?: ErrorDetails<C>;
  readonly key?: string;
  readonly params?: TranslationParams;

  constructor(args: RpcErrorArgs<C>) {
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

  /** Narrows this error by `code`, typing `details` from ErrorDetailsMap. */
  is<K extends ErrorCode>(code: K): this is RpcError<K> {
    return (this.code as ErrorCode) === code;
  }

  toJSON(): ErrorBody<C> {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      ...(this.details !== undefined ? { details: this.details } : {}),
      ...(this.params ? { key: this.key, params: this.params } : {}),
    } as ErrorBody<C>;
  }
}

/**
 * A handler's own refusal (a record not found, a rule the input breaks):
 * HTTP_ERROR with the status and message it gives.
 */
export class HttpError extends RpcError<"HTTP_ERROR"> {
  constructor(status: number, message: string, params?: TranslationParams) {
    super({ status, code: "HTTP_ERROR", message, params });
    this.name = "HttpError";
  }
}

export function isRpcError(value: unknown): value is RpcError {
  return value instanceof RpcError;
}

/**
 * Any failure as an RpcError: an RpcError as it is, an argument that is no id
 * as a refusal of it, anything else as INTERNAL_ERROR with the one user-facing
 * wording (the window translates it), its cause logged as "<where> failed".
 */
export function toRpcError(error: unknown, where: string): RpcError {
  if (isRpcError(error)) return error;
  if (error instanceof InvalidPublicId) return new HttpError(400, '"{{id}}" is not an id', { id: error.value });
  console.error(`${where} failed:`, error);
  return new RpcError({ status: 500, code: "INTERNAL_ERROR", message: "Something went wrong. Please try again.", cause: error });
}
