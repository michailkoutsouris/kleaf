import { z } from "zod";
import { mutationBase, noArgs } from "./common";

const orgId = z.string().min(1).max(64);
const userId = z.string().min(1).max(64);
const leadStatus = z.enum(["new", "contacted", "qualified", "won", "lost"]);
const reportKind = z.enum(["feature", "bug"]);
const featureStatus = z.enum([
  "open",
  "under_review",
  "planned",
  "in_progress",
  "completed",
  "declined",
]);
const bugStatus = z.enum(["open", "confirmed", "in_progress", "resolved", "closed", "wont_fix"]);

const featuresObj = z
  .object({
    reportBuilder: z.boolean(),
    myData: z.boolean(),
    accountingExport: z.boolean(),
    multiOrg: z.boolean(),
    bulkIngest: z.boolean(),
    sso: z.boolean(),
  })
  .partial()
  .passthrough();

// Schemas for the platform-admin (admin.*) family. NOT part of rpcSchemas — the
// dispatcher validates admin args against this map inside the requirePlatformAdmin
// branch (admin.* handlers live outside the org-scoped registry).
export const adminSchemas: Record<string, z.ZodTypeAny> = {
  "admin.whoami": noArgs,
  "admin.listUsers": z
    .object({
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
      search: z.string().trim().max(200).optional(),
    })
    .passthrough(),
  "admin.listOrgs": z
    .object({
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
    })
    .passthrough(),
  "admin.getOrg": z.object({ organizationId: orgId }).passthrough(),
  "admin.getPolarCustomerState": z.object({ organizationId: orgId }).passthrough(),
  "admin.getUser": z.object({ userId }).passthrough(),
  "admin.listAdmins": noArgs,
  "admin.listAudit": z
    .object({ limit: z.number().int().min(1).max(200).optional() })
    .passthrough(),
  "admin.listLeads": z
    .object({
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
      status: leadStatus.optional(),
    })
    .passthrough(),
  "admin.updateLead": z
    .object({
      ...mutationBase,
      publicId: z.string().min(1).max(64),
      status: leadStatus.optional(),
      assignedToUserId: z.string().trim().max(64).nullable().optional(),
      internalNotes: z.string().trim().max(5_000).nullable().optional(),
    })
    .passthrough(),
  "admin.listReports": z
    .object({
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).optional(),
      kind: reportKind.optional(),
      status: z.string().trim().max(80).optional(),
    })
    .passthrough(),
  "admin.updateReport": z
    .object({
      ...mutationBase,
      kind: reportKind,
      id: z.string().min(1).max(64),
      status: z.union([featureStatus, bugStatus]),
    })
    .passthrough(),
  "admin.setEntitlements": z
    .object({
      ...mutationBase,
      organizationId: orgId,
      plan: z.enum(["free", "starter", "growth", "business", "enterprise"]).optional(),
      status: z.enum(["active", "trialing", "past_due", "canceled", "paused"]).optional(),
      seatLimit: z.number().int().min(0).max(100_000).nullable().optional(),
      orgLimit: z.number().int().min(0).max(100_000).nullable().optional(),
      creditAllowance: z.number().int().min(0).max(100_000_000).nullable().optional(),
      features: featuresObj.optional(),
      applyCredits: z.boolean().optional(),
    })
    .passthrough(),
  "admin.setUserBan": z
    .object({
      ...mutationBase,
      userId,
      banned: z.boolean(),
      reason: z.string().trim().max(500).optional(),
    })
    .passthrough(),
  "admin.logImpersonation": z
    .object({
      ...mutationBase,
      targetUserId: z.string().max(64).optional(),
      action: z.enum(["start", "stop"]).optional(),
      phase: z.enum(["requested", "completed", "failed"]).optional(),
      requestId: z.string().uuid().optional(),
    })
    .passthrough(),
};
