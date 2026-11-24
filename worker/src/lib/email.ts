import type { Env } from "../types";

// Minimal Resend sender. Degrades gracefully (logs) when RESEND_API_KEY is
// unset — mirrors the graceful-degradation behavior in convex/lib/email/client.ts.
/** True when outbound email is actually deliverable (API key present). */
export const emailConfigured = (env: Env) => Boolean(env.RESEND_API_KEY);

/** A provider response proves the request was rejected and is safe to retry. */
export class ResendRejectedError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Resend rejected the email request (${status}).`);
    this.name = "ResendRejectedError";
    this.status = status;
  }
}

export async function sendMail(
  env: Env,
  args: {
    to: string;
    subject: string;
    html: string;
    text?: string;
    /** Stable logical delivery key. Resend deduplicates this provider-side. */
    idempotencyKey?: string;
    /** Optional file attachments; content is base64 (no data: prefix). */
    attachments?: Array<{ filename: string; content: string }>;
  },
) {
  if (!env.RESEND_API_KEY) {
    console.warn(
      `[email] RESEND_API_KEY unset — would send "${args.subject}" to ${args.to}`,
    );
    return { skipped: true } as const;
  }

  const from = env.RESEND_FROM_NAME
    ? `${env.RESEND_FROM_NAME} <${env.RESEND_FROM_EMAIL}>`
    : env.RESEND_FROM_EMAIL || "no-reply@lmkorvin.com";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      ...(args.idempotencyKey
        ? { "Idempotency-Key": args.idempotencyKey }
        : {}),
    },
    body: JSON.stringify({
      from,
      to: args.to,
      subject: args.subject,
      html: args.html,
      text: args.text,
      reply_to: env.RESEND_REPLY_TO || undefined,
      attachments: args.attachments?.length ? args.attachments : undefined,
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    // Do not retain or surface the provider body: it may echo recipient data.
    await res.body?.cancel().catch(() => undefined);
    throw new ResendRejectedError(res.status);
  }
  const payload: { id?: string } = await res
    .json<{ id?: string }>()
    .catch(() => ({}));
  return { skipped: false, id: payload.id ?? null } as const;
}
