// What the main process answers a preload call with, like the API and the
// local service: a status and a JSON body; an error's body is the RpcError's JSON.
import { RpcError } from "../service/src/lib/rpc-error";
import type { ErrorCode } from "../src/shared/errors";
import type { TranslationParams } from "../src/shared/i18n-core";
import type { ApiResponse } from "../service/src/local/http-adapter";
import type { ServiceOp, ServiceRefusal, ServiceReply, ServiceRequest, ServiceResult } from "../service/src/local/process-adapter";

export type Reply = ApiResponse;

export const ok = <T>(body: T) => ({ status: 200, body });

export const refuse = (status: number, code: ErrorCode, message: string, params?: TranslationParams): ServiceRefusal => ({
  status,
  body: new RpcError({ status, code, message, params }).toJSON(),
});

/** A call to the local service (service-client.ts), typed by its contract. */
export type ServiceCall = <R extends ServiceRequest>(request: R) => Promise<ServiceReply<R["op"]>>;

/** Whether the service answered with success: the body is then the operation's result. */
export const served = <Op extends ServiceOp>(reply: ServiceReply<Op>): reply is { status: number; body: ServiceResult<Op> } =>
  reply.status === 200;
