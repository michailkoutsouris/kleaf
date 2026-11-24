// Server-side Cloudflare Turnstile verification for custom endpoints (Better
// Auth's captcha plugin only covers /api/auth/*). No-op when Turnstile is
// disabled or unconfigured, so public endpoints keep working in dev.
import type { Env } from "../types";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export const turnstileEnabled = (env: Env): boolean =>
  env.TURNSTILE_ENABLED === "true" && Boolean(env.TURNSTILE_SECRET_KEY);

/** Verify a Turnstile token. Returns true when disabled (nothing to enforce). */
export async function verifyTurnstile(
  env: Env,
  token: string | null | undefined,
  remoteIp?: string | null,
): Promise<boolean> {
  if (!turnstileEnabled(env)) return true;
  if (!token) return false;

  const body = new FormData();
  body.append("secret", env.TURNSTILE_SECRET_KEY as string);
  body.append("response", token);
  if (remoteIp) body.append("remoteip", remoteIp);

  try {
    const res = await fetch(SITEVERIFY_URL, { method: "POST", body });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
