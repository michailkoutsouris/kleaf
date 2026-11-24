import type { Pool } from "@neondatabase/serverless";

import type { Env } from "../types";
import {
  emailConfigured,
  ResendRejectedError,
  sendMail,
} from "./email";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  failExternalEffect,
  markExternalEffectUnknown,
} from "./external-effect";
import type { ExternalIntentScope } from "./external-intents";
import { RpcError } from "./rpc-error";

type MailArgs = Parameters<typeof sendMail>[1];

/** Provider-safe Resend delivery used by auth and scheduled/system work. */
export async function sendMailWithIntent(
  args: ExternalIntentScope & {
    env: Env;
    pool: Pool;
    operation: string;
    clientMutationId: string;
    providerIdempotencyKey: string;
    request: unknown;
    mail: MailArgs;
    actorUserId?: string | null;
  },
) {
  if (!emailConfigured(args.env)) return sendMail(args.env, args.mail);

  const claim = await beginExternalEffect({
    pool: args.pool,
    scopeType: args.scopeType,
    scopeId: args.scopeId,
    operation: args.operation,
    provider: "resend",
    clientMutationId: args.clientMutationId,
    providerIdempotencyKey: args.providerIdempotencyKey,
    request: args.request,
    actorUserId: args.actorUserId,
  });
  if (claim.kind === "confirmed") {
    return { skipped: false, id: claim.intent.providerResultId } as const;
  }

  let delivery: Awaited<ReturnType<typeof sendMail>>;
  try {
    delivery = await sendMail(args.env, {
      ...args.mail,
      idempotencyKey: args.providerIdempotencyKey,
    });
  } catch (error) {
    if (error instanceof ResendRejectedError) {
      await failExternalEffect({
        pool: args.pool,
        claim,
        errorCode: `RESEND_HTTP_${error.status}`,
      });
      throw new RpcError({
        status: 502,
        code: "EXTERNAL_PROVIDER_REJECTED",
        message: "The email provider rejected the request.",
        retryable: false,
        details: { intentId: claim.intent.id, operation: claim.intent.operation },
        cause: error,
      });
    }
    await markExternalEffectUnknown({
      pool: args.pool,
      claim,
      errorCode: externalErrorCode(error, "RESEND"),
    });
    throw externalOutcomeUnknown(claim, error);
  }
  await confirmExternalEffect({
    pool: args.pool,
    claim,
    providerResultId: delivery.id,
  });
  return delivery;
}
