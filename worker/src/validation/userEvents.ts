// Argument schemas for worker/src/routes/userEvents.ts — the active-events
// poll reads nothing from args (user/session scoping comes from the session).
import { noArgs, z } from "./common";

export const userEventsSchemas: Record<string, z.ZodTypeAny> = {
  "userEvents.listActive": noArgs,
};
