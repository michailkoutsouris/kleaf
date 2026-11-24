// Argument schemas for worker/src/routes/feedback.ts — derived from every
// `args.*` read in the handlers. Types and bounds only; the handler keeps its
// own "Title is required" check and priority/severity defaulting.
import { longText, mutationBase, noArgs, z } from "./common";

const submissionBase = {
  ...mutationBase,
  title: z.string().min(1).max(500),
  description: longText.optional().nullable(),
};

export const feedbackSchemas: Record<string, z.ZodTypeAny> = {
  "feedback.submitFeatureRequest": z
    .object({
      ...submissionBase,
      priority: z.string().max(50).optional().nullable(),
    })
    .passthrough(),
  "feedback.listFeatureRequests": noArgs,
  "feedback.submitBugReport": z
    .object({
      ...submissionBase,
      severity: z.string().max(50).optional().nullable(),
    })
    .passthrough(),
  "feedback.listBugReports": noArgs,
};
