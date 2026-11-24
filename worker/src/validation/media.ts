// Argument schemas for worker/src/routes/media.ts — the avatar upload-URL
// generator reads nothing from args (session-scoped HMAC token only).
import { noArgs, z } from "./common";

export const mediaSchemas: Record<string, z.ZodTypeAny> = {
  "media.generateAvatarUploadUrl": noArgs,
};
