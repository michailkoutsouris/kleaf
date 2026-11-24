import { betterAuth } from "better-auth";
import {
  admin,
  captcha,
  emailOTP,
  organization,
  twoFactor,
} from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import type { Pool } from "@neondatabase/serverless";
import type { Env } from "./types";
import { ac, roles } from "./lib/access";
import { billingEnabled } from "./lib/entitlements";
import { billingOrganizationOptions } from "./lib/billing-hooks";
import { canonicalRequestHash } from "./lib/request-hash";
import { sendMailWithIntent } from "./lib/resend-effect";

export type Auth = ReturnType<typeof createAuth>;

function resolveTrustedOrigins(env: Env): string[] {
  const defaults = [
    "https://app.lmkorvin.com",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
  ];
  const extra = (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const all = new Set([
    ...defaults,
    ...extra,
    ...(env.FRONTEND_URL ? [env.FRONTEND_URL] : []),
    ...(env.BETTER_AUTH_URL ? [env.BETTER_AUTH_URL] : []),
    ...(env.CONSOLE_URL ? [env.CONSOLE_URL] : []), // console.lmkorvin.com
  ]);
  return [...all];
}

function resolveRpId(env: Env): string {
  if (env.PASSKEY_RP_ID) return env.PASSKEY_RP_ID;
  try {
    return new URL(env.BETTER_AUTH_URL).hostname;
  } catch {
    return "localhost";
  }
}

// True when the API is served on the lmkorvin.com domain (prod) — gates the
// cross-subdomain cookie so local dev (localhost) keeps a host-only cookie.
function onLmKorvinDomain(env: Env): boolean {
  try {
    return new URL(env.BETTER_AUTH_URL).hostname.endsWith("lmkorvin.com");
  } catch {
    return false;
  }
}

// Console dormancy switch. While unset the admin() plugin is NOT registered (so
// Better Auth needs no admin columns and its session hook never reads user.banned)
// and the cookie stays host-only (no forced re-login). Arm only AFTER auth:migrate
// + db:migrate(0015) on prod.
const consoleEnabled = (env: Env): boolean => env.CONSOLE_ENABLED === "true";

// The console rollout changed the session cookie from host-only to a shared
// lmkorvin.com cookie. Keep the new shared cookie under a distinct name so an
// old host-only cookie with the same name cannot win cookie parsing and turn a
// valid session into an apparent 401 loop.
const SHARED_SESSION_COOKIE_PREFIX = "lmkorvin-v2";

async function authSecretFingerprint(env: Env, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.BETTER_AUTH_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function sendAuthMail(
  env: Env,
  pool: Pool,
  args: {
    scopeType: "organization" | "user";
    scopeId: string;
    operation: string;
    request: unknown;
    mail: Parameters<typeof sendMailWithIntent>[0]["mail"];
    actorUserId?: string | null;
  },
) {
  const deliveryHash = await canonicalRequestHash({
    operation: args.operation,
    scopeType: args.scopeType,
    scopeId: args.scopeId,
    request: args.request,
  });
  return sendMailWithIntent({
    env,
    pool,
    scopeType: args.scopeType,
    scopeId: args.scopeId,
    operation: args.operation,
    clientMutationId: `auth:${deliveryHash}`,
    providerIdempotencyKey: `resend-auth:${deliveryHash}`,
    request: args.request,
    mail: args.mail,
    actorUserId: args.actorUserId,
  });
}

async function resolveUserIdByEmail(pool: Pool, email: string) {
  const result = await pool.query(
    `SELECT "id" FROM "user" WHERE lower("email") = lower($1) LIMIT 1`,
    [email],
  );
  return (result.rows[0] as { id?: string } | undefined)?.id ?? null;
}

/**
 * Standalone Better Auth instance for the Worker. One per request because the
 * Neon pool is request-scoped. Ports the plugin config from
 * convex/betterAuth/auth.ts, swapping the Convex adapter for Neon Postgres and
 * dropping the Convex bridge plugin (the Worker authenticates via the Better
 * Auth session cookie directly — no JWT handoff needed).
 *
 * `pool` is a node-postgres-compatible pool (@neondatabase/serverless); Better
 * Auth detects it and uses its Postgres (Kysely) dialect. If a future Better
 * Auth version stops auto-detecting the Neon pool, switch to an explicit
 * `database: { dialect: new PostgresDialect({ pool }), type: "postgres" }`.
 */
export function createAuth(env: Env, pool: Pool) {
  const turnstileEnabled =
    env.TURNSTILE_ENABLED === "true" && Boolean(env.TURNSTILE_SECRET_KEY);

  const socialProviders: Record<string, unknown> = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    socialProviders.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    };
  }
  if (env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET) {
    socialProviders.microsoft = {
      clientId: env.MICROSOFT_CLIENT_ID,
      clientSecret: env.MICROSOFT_CLIENT_SECRET,
      tenantId: env.MICROSOFT_TENANT_ID || "common",
    };
  }
  if (env.FACEBOOK_CLIENT_ID && env.FACEBOOK_CLIENT_SECRET) {
    socialProviders.facebook = {
      clientId: env.FACEBOOK_CLIENT_ID,
      clientSecret: env.FACEBOOK_CLIENT_SECRET,
    };
  }

  return betterAuth({
    appName: "LM Korvin",
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    database: pool,
    trustedOrigins: resolveTrustedOrigins(env),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      revokeSessionsOnPasswordReset: true,
      async sendResetPassword({ user, url }) {
        const resetFingerprint = await authSecretFingerprint(env, url);
        await sendAuthMail(env, pool, {
          scopeType: "user",
          scopeId: user.id,
          operation: "auth.sendResetPassword",
          request: { userId: user.id, resetFingerprint },
          actorUserId: user.id,
          mail: {
            to: user.email,
            subject: "Reset your LM Korvin password",
            html: `<p>Reset your password:</p><p><a href="${url}">${url}</a></p>`,
            text: `Reset your password: ${url}`,
          },
        });
      },
    },
    socialProviders,
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: ["google", "microsoft", "facebook"],
        allowDifferentEmails: true,
      },
    },
    // firstName/lastName are set by the social-profile mapping and the
    // update-profile endpoint (parity with the Convex user schema).
    user: {
      additionalFields: {
        firstName: { type: "string", required: false, input: true },
        lastName: { type: "string", required: false, input: true },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // 1 day
      // Cache the session in a short-lived signed cookie so most authenticated
      // requests resolve `getSession` from the cookie instead of a DB round-trip
      // (the per-request WebSocket pool then only connects for /api/auth/* and
      // withTxDb transactions). A revoked session stays valid until this TTL
      // lapses — 5 min is an acceptable window given updateAge stays at 1 day.
      cookieCache: { enabled: true, maxAge: 5 * 60 }, // 5 minutes

    },
    advanced: {
      cookiePrefix: SHARED_SESSION_COOKIE_PREFIX,
      // Scope the session cookie to `.lmkorvin.com` so app.* and console.* share
      // it (the admin console calls the API cross-origin). Gated on BOTH the
      // console being armed AND the prod host — a `.lmkorvin.com` cookie would
      // never be sent to localhost, and we don't want to re-auth prod sessions
      // until the console is actually going live. Flipping this re-auths existing
      // prod sessions once (their cookie Domain changes).
      crossSubDomainCookies:
        consoleEnabled(env) && onLmKorvinDomain(env)
          ? { enabled: true, domain: "lmkorvin.com" }
          : { enabled: false },
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"],
      },
    },
    plugins: [
      twoFactor({
        issuer: "LM Korvin",
        backupCodeOptions: { amount: 6, length: 8 },
      }),
      passkey({
        rpID: resolveRpId(env),
        rpName: "LM Korvin",
      }),
      organization({
        allowUserToCreateOrganization: true,
        organizationLimit: 3,
        creatorRole: "owner",
        ac,
        roles,
        async sendInvitationEmail(data) {
          const url = `${env.FRONTEND_URL || env.BETTER_AUTH_URL}/accept-invitation/${data.id}`;
          await sendAuthMail(env, pool, {
            scopeType: "organization",
            scopeId: data.organization.id,
            operation: "auth.sendInvitation",
            request: {
              invitationId: data.id,
              organizationId: data.organization.id,
            },
            actorUserId: data.inviter.user.id,
            mail: {
              to: data.email,
              subject: `You're invited to ${data.organization.name} on LM Korvin`,
              html: `<p>${data.inviter.user.name} invited you to ${data.organization.name}.</p><p><a href="${url}">Accept invitation</a></p>`,
              text: `Accept invitation: ${url}`,
            },
          });
        },
        // Plan seat limits + signup trial — only active when billing is armed;
        // while dormant the org plugin keeps its current uncapped behaviour.
        ...(billingEnabled(env) ? billingOrganizationOptions(env) : {}),
      }),
      // Platform-admin plugin — powers the cross-tenant console (impersonation,
      // user listing/ban, role). Registered ONLY when the console is armed: its
      // session hook reads user.banned, which auth:migrate must add first, so an
      // un-migrated deploy would break auth if this were unconditional. adminUserIds
      // is the hardcoded env allowlist; the authoritative gate for our own admin.* RPCs
      // is requirePlatformAdmin. Uses its OWN
      // access-control (admin|user), separate from the org `ac`/`roles` above.
      ...(consoleEnabled(env)
        ? [
            admin({
              adminUserIds: (env.PLATFORM_ADMIN_USER_IDS ?? "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              impersonationSessionDuration: 60 * 60, // 1 hour cap
            }),
          ]
        : []),
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        disableSignUp: true,
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp }) {
          const userId = await resolveUserIdByEmail(pool, email);
          if (!userId) throw new Error("Verification email user could not be resolved");
          const otpFingerprint = await authSecretFingerprint(env, otp);
          await sendAuthMail(env, pool, {
            scopeType: "user",
            scopeId: userId,
            operation: "auth.sendVerificationOtp",
            request: { userId, otpFingerprint },
            actorUserId: userId,
            mail: {
              to: email,
              subject: "Your LM Korvin verification code",
              html: `<p>Your code is <strong>${otp}</strong>. It expires in 5 minutes.</p>`,
              text: `Your LM Korvin code is ${otp} (expires in 5 minutes).`,
            },
          });
        },
      }),
      ...(turnstileEnabled
        ? [
            captcha({
              provider: "cloudflare-turnstile",
              secretKey: env.TURNSTILE_SECRET_KEY!,
              endpoints: [
                "/sign-in/email",
                "/sign-up/email",
                "/request-password-reset",
              ],
            }),
          ]
        : []),
    ],
  });
}
