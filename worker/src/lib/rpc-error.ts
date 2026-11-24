export type RpcErrorDetails = Record<string, unknown>;

export class RpcError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId?: string;
  readonly details?: RpcErrorDetails;

  constructor(args: {
    status: number;
    code: string;
    message: string;
    retryable?: boolean;
    requestId?: string;
    details?: RpcErrorDetails;
    cause?: unknown;
  }) {
    super(args.message, { cause: args.cause });
    this.name = "RpcError";
    this.status = args.status;
    this.code = args.code;
    this.retryable = args.retryable ?? false;
    this.requestId = args.requestId;
    this.details = args.details;
  }

  toJSON() {
    return {
      status: this.status,
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      requestId: this.requestId,
      details: this.details,
    };
  }
}

export function isRpcError(value: unknown): value is RpcError {
  return value instanceof RpcError;
}
