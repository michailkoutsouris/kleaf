// Short-lived signed upload tokens for R2 avatar uploads. The avatar upload
// happens via a plain cross-origin POST (no session cookie), so we authorize it
// with an HMAC token minted by an authenticated RPC — the Workers-native
// equivalent of an S3 presigned PUT.
import type { Env } from "../types";

const UPLOAD_TTL_MS = 5 * 60 * 1000;

function base64UrlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "=");
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmac(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return base64UrlEncode(new Uint8Array(sig));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface UploadClaims {
  orgId: string;
  userId: string;
  exp: number;
}

export async function signUploadToken(env: Env, claims: { orgId: string; userId: string }, nowMs: number): Promise<string> {
  const payload = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ orgId: claims.orgId, userId: claims.userId, exp: nowMs + UPLOAD_TTL_MS } satisfies UploadClaims)),
  );
  const sig = await hmac(env.UPLOAD_TOKEN_SECRET, payload);
  return `${payload}.${sig}`;
}

export async function verifyUploadToken(env: Env, token: string | undefined | null, nowMs: number): Promise<UploadClaims | null> {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmac(env.UPLOAD_TOKEN_SECRET, payload);
  if (!timingSafeEqual(sig, expected)) return null;
  let claims: UploadClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as UploadClaims;
  } catch {
    return null;
  }
  if (!claims.orgId || !claims.userId || typeof claims.exp !== "number" || claims.exp < nowMs) return null;
  return claims;
}
