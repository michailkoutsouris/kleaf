import { signUploadToken } from "../lib/uploadToken";
import type { RpcHandler } from "./types";

// Returns an absolute, short-lived upload URL the client POSTs the avatar blob
// to (see POST /api/files). Mirrors the Convex media.generateAvatarUploadUrl
// 2-step flow: get URL → POST file → { storageId }.
const generateAvatarUploadUrl: RpcHandler = async ({ env, session }) => {
  const token = await signUploadToken(env, { orgId: session.organizationId, userId: session.userId }, Date.now());
  const base = (env.BETTER_AUTH_URL || "").replace(/\/+$/, "");
  return `${base}/api/files?token=${encodeURIComponent(token)}`;
};

export const mediaHandlers: Record<string, RpcHandler> = {
  "media.generateAvatarUploadUrl": generateAvatarUploadUrl,
};
