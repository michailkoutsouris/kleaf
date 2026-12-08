export type RpcErrorDetails = Record<string, unknown>;

export class RpcError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: RpcErrorDetails;

  constructor(args: {
    status: number;
    code: string;
    message: string;
    details?: RpcErrorDetails;
    cause?: unknown;
  }) {
    super(args.message, { cause: args.cause });
    this.name = "RpcError";
    this.status = args.status;
    this.code = args.code;
    this.details = args.details;
  }

  toJSON() {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      details: this.details,
    };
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
