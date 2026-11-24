// myDATA domain — real transmission of issued documents to ΑΑΔΕ (compliance
// track P2). Dormant until BOTH the worker flag MYDATA_ENABLED === "true" AND
// the org has saved its AADE ERP-channel credentials; nothing transmits
// implicitly — submission is an explicit user action per document.
//
// Invariants:
// - A document with a MARK is registered with ΑΑΔΕ: deleteInvoice refuses it
//   (cancel at AADE first via mydata.cancelInvoice, owner/admin only).
// - Credit notes (5.1) require the credited document's MARK (associated).
// - Every attempt (success or failure) is appended to mydata_transmissions
//   with the raw request/response for reconciliation.
import { and, desc, eq } from "drizzle-orm";
import { createPool, type Db } from "../db/client";
import {
  invoices,
  mydataCredentials,
  mydataTransmissions,
  type Invoice,
} from "../db/schema";
import { MANAGE_ROLES } from "../lib/access";
import { logEntityActivity } from "../lib/activity";
import { requireFeature } from "../lib/entitlements";
import {
  beginExternalEffect,
  confirmExternalEffect,
  externalErrorCode,
  externalOutcomeUnknown,
  failExternalEffect,
  markExternalEffectUnknown,
} from "../lib/external-effect";
import {
  buildInvoicesDocXml,
  cancelInvoiceAtAade,
  maskSecret,
  sendInvoiceToAade,
  type MydataCredentials,
  type MydataInvoiceInput,
} from "../lib/mydata";
import { getMutationReceipt, writeMutationReceipt } from "../lib/sync";
import { normalizePublicId } from "../lib/publicIds";
import { runOrgMutation } from "../lib/mutation-executor";
import { lockMutationResources } from "../lib/mutation-races";
import { HttpError } from "../session";
import type { Env } from "../types";
import type { RpcHandler } from "./types";

const mydataEnabled = (env: Env) => env.MYDATA_ENABLED === "true";

function requireClientMutationId(args: Record<string, unknown>) {
  const clientMutationId = String(args.clientMutationId ?? "").trim();
  if (!clientMutationId) throw new HttpError(400, "clientMutationId is required");
  return clientMutationId;
}

async function loadCredentials(
  db: Db,
  organizationId: string,
): Promise<(MydataCredentials & { rowId: string }) | null> {
  const rows = await db
    .select()
    .from(mydataCredentials)
    .where(eq(mydataCredentials.organizationId, organizationId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    rowId: row.id,
    aadeUserId: row.aadeUserId,
    subscriptionKey: row.subscriptionKey,
    environment: row.environment as MydataCredentials["environment"],
  };
}

async function loadInvoice(
  db: Db,
  organizationId: string,
  id: string,
): Promise<Invoice | null> {
  const rows = await db
    .select()
    .from(invoices)
    .where(
      and(
        eq(invoices.organizationId, organizationId),
        eq(invoices.publicId, normalizePublicId(id)),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

function requireTransmissionReady(env: Env) {
  if (!mydataEnabled(env)) {
    throw new HttpError(503, "myDATA transmission is not enabled");
  }
}

async function appendTransmission(
  db: Db,
  row: typeof mydataTransmissions.$inferInsert,
) {
  await db.insert(mydataTransmissions).values(row);
}

/** Build the transmission payload from an invoice snapshot row. */
function buildPayload(
  invoice: Invoice,
  issuerVatNumber: string,
  correlatedMark?: string,
): MydataInvoiceInput {
  const lines = (invoice.lineItems as Array<{
    netAmount: number;
    vatAmount: number;
    vatRate: number;
    quantity?: number;
  }>).map((line) => ({
    netAmount: Number(line.netAmount ?? 0),
    vatAmount: Number(line.vatAmount ?? 0),
    vatRate: Number(line.vatRate ?? 0),
    quantity: Number(line.quantity ?? 1),
  }));
  const totals = invoice.totals as {
    netAmount: number;
    vatAmount: number;
    grossAmount: number;
  };
  const customer = invoice.customerSnapshot as {
    taxId?: string;
    country?: string;
  } | null;
  return {
    issuerVatNumber,
    counterpartVatNumber: customer?.taxId || undefined,
    counterpartCountry:
      customer?.country && customer.country.length === 2
        ? customer.country
        : "GR",
    series: invoice.series ?? "0",
    sequenceNumber: Number(invoice.sequenceNumber ?? 0),
    issueDate: invoice.issueDate,
    docType: invoice.mydataDocType ?? "1.1",
    currency: invoice.currency,
    lines,
    totals: {
      netAmount: Number(totals?.netAmount ?? 0),
      vatAmount: Number(totals?.vatAmount ?? 0),
      grossAmount: Number(totals?.grossAmount ?? 0),
    },
    paymentMethod: invoice.paymentMethod ?? undefined,
    correlatedMark,
    ...buildDeliveryFields(invoice),
  };
}

// Delivery notes (9.3): map deliveryDetails → transport header fields.
const MOVE_PURPOSE_CODES: Record<string, number> = {
  sale: 1,
  return: 5,
  storage: 6,
  internal_transfer: 8,
};

function buildDeliveryFields(invoice: Invoice): Partial<MydataInvoiceInput> {
  if (invoice.documentKind !== "delivery_note") return {};
  const details = (invoice.deliveryDetails ?? {}) as {
    vehiclePlate?: string | null;
    purpose?: string | null;
    dispatchDate?: string | null;
    dispatchTime?: string | null;
  };
  return {
    movePurpose: MOVE_PURPOSE_CODES[details.purpose ?? "sale"] ?? 1,
    dispatchDate: details.dispatchDate ?? invoice.issueDate,
    dispatchTime: details.dispatchTime ?? undefined,
    vehicleNumber: details.vehiclePlate ?? undefined,
  };
}

// ── handlers ────────────────────────────────────────────────────────────────

/** Masked settings for the org (safe for editors: no full key). */
const getSettings: RpcHandler = async ({ db, env, session }) => {
  const creds = await loadCredentials(db, session.organizationId);
  return {
    enabled: mydataEnabled(env),
    configured: creds !== null,
    aadeUserId: creds?.aadeUserId ?? null,
    subscriptionKeyMasked: creds ? maskSecret(creds.subscriptionKey) : null,
    environment: creds?.environment ?? null,
  };
};

/** Save/replace the org's AADE credentials (owner/admin). */
const saveCredentials: RpcHandler = async ({ env, pool, session, args }) => {
  if (!MANAGE_ROLES.has(session.role)) {
    throw new HttpError(403, "Owner or admin role required");
  }
  const aadeUserId = String(args.aadeUserId ?? "").trim();
  const subscriptionKey = String(args.subscriptionKey ?? "").trim();
  const environment = String(args.environment ?? "sandbox");
  if (!aadeUserId || !subscriptionKey) {
    throw new HttpError(400, "AADE user id and subscription key are required");
  }
  if (environment !== "sandbox" && environment !== "production") {
    throw new HttpError(400, "Environment must be sandbox or production");
  }

  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: session.organizationId,
        operationName: "mydata.saveCredentials",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        deviceId: args.deviceId,
        actorUserId: session.userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          {
            table: "mydata_credentials",
            publicId: session.organizationId,
          },
        ]);
        const now = Date.now();
        const existing = await loadCredentials(tx, session.organizationId);
        if (existing) {
          await tx
            .update(mydataCredentials)
            .set({
              aadeUserId,
              subscriptionKey,
              environment,
              updatedAt: now,
              updatedByUserId: session.userId,
            })
            .where(
              and(
                eq(mydataCredentials.id, existing.rowId),
                eq(mydataCredentials.organizationId, session.organizationId),
              ),
            );
        } else {
          await tx.insert(mydataCredentials).values({
            organizationId: session.organizationId,
            aadeUserId,
            subscriptionKey,
            environment,
            createdAt: now,
            updatedByUserId: session.userId,
          });
        }
        return {
          result: {
            configured: true,
            aadeUserId,
            subscriptionKeyMasked: maskSecret(subscriptionKey),
            environment,
          },
          entityKinds: ["mydata_credentials"],
          touchedSyncIds: [session.organizationId],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

/** Transmit one issued document to ΑΑΔΕ (explicit user action, editor+). */
const submitInvoice: RpcHandler = async ({ db, env, session, args, pool }) => {
  const orgId = session.organizationId;
  const clientMutationId = requireClientMutationId(args);
  requireTransmissionReady(env);
  await requireFeature(env, orgId, "myData");
  const receipt = await getMutationReceipt(db, orgId, args.clientMutationId);
  if (receipt) return receipt.result;

  const invoice = await loadInvoice(db, orgId, String(args.id));
  if (!invoice || invoice.deletedAt != null) {
    throw new HttpError(404, "Invoice not found");
  }
  if (invoice.cancelledAt != null) {
    throw new HttpError(409, "Cancelled documents cannot be transmitted");
  }
  // Idempotent: already registered → return the existing state.
  if (invoice.mydataMark) {
    return {
      status: invoice.mydataStatus,
      mark: invoice.mydataMark,
      uid: invoice.mydataUid,
      qrUrl: invoice.mydataQrUrl,
    };
  }

  const creds = await loadCredentials(db, orgId);
  if (!creds && env.MYDATA_MOCK !== "true") {
    throw new HttpError(
      400,
      "Configure myDATA credentials in Organization Settings first",
    );
  }

  const issuer = invoice.issuerSnapshot as { taxId?: string } | null;
  const issuerVatNumber = issuer?.taxId?.trim();
  if (!issuerVatNumber) {
    throw new HttpError(
      409,
      "The organization tax ID (ΑΦΜ) is missing from this document",
    );
  }

  // Associated credit notes must reference the credited document's MARK.
  let correlatedMark: string | undefined;
  if (invoice.documentKind === "credit_note" && invoice.relatedInvoicePublicId) {
    const original = await loadInvoice(db, orgId, invoice.relatedInvoicePublicId);
    if (!original?.mydataMark) {
      throw new HttpError(
        409,
        "Transmit the credited document first (the credit note references its MARK)",
      );
    }
    correlatedMark = original.mydataMark;
  }

  const payload = buildPayload(invoice, issuerVatNumber, correlatedMark);
  const xml = buildInvoicesDocXml(payload);
  const fallbackCreds: MydataCredentials =
    creds ?? { aadeUserId: "mock", subscriptionKey: "mock", environment: "sandbox" };
  const activePool = pool ?? createPool(env);
  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: orgId,
    operation: "mydata.submitInvoice",
    provider: "aade-mydata",
    clientMutationId,
    providerIdempotencyKey: `mydata-submit:${orgId}:${invoice.publicId}`,
    request: {
      invoicePublicId: invoice.publicId,
      environment: fallbackCreds.environment,
      xml,
    },
    actorUserId: session.userId,
  });

  if (claim.kind === "confirmed") {
    const mark = claim.intent.providerResultId;
    const uid = claim.intent.providerRequestId;
    if (!mark) {
      throw new HttpError(409, "The confirmed myDATA request requires reconciliation");
    }
    const now = Date.now();
    await db
      .update(invoices)
      .set({
        mydataStatus: "submitted",
        mydataMark: mark,
        mydataUid: uid,
        mydataSubmittedAt: now,
        mydataError: null,
        updatedAt: now,
      })
      .where(eq(invoices.id, invoice.id));
    const result = { status: "submitted", mark, uid, qrUrl: null };
    await writeMutationReceipt(db, {
      organizationId: orgId,
      clientMutationId: args.clientMutationId,
      deviceId: args.deviceId,
      result,
      entityKinds: ["invoices"],
      touchedSyncIds: [String(invoice.syncId ?? invoice.publicId)],
    });
    return result;
  }

  let sendResult: Awaited<ReturnType<typeof sendInvoiceToAade>>;
  try {
    sendResult = await sendInvoiceToAade(env, fallbackCreds, xml);
  } catch (error) {
    await markExternalEffectUnknown({
      pool: activePool,
      claim,
      errorCode: externalErrorCode(error, "MYDATA_SUBMIT"),
    });
    const now = Date.now();
    await appendTransmission(db, {
      organizationId: orgId,
      invoicePublicId: invoice.publicId,
      direction: "send",
      status: "unknown_reconcile",
      environment: creds?.environment ?? "mock",
      errorMessage: "Provider outcome unknown; reconciliation required",
      requestPayload: xml,
      createdAt: now,
      createdByUserId: session.userId,
    });
    await db
      .update(invoices)
      .set({
        mydataStatus: "pending",
        mydataError: "Provider outcome unknown; reconciliation required",
        updatedAt: now,
      })
      .where(eq(invoices.id, invoice.id));
    throw externalOutcomeUnknown(claim, error);
  }

  if (sendResult.ok) {
    await confirmExternalEffect({
      pool: activePool,
      claim,
      providerRequestId: sendResult.uid,
      providerResultId: sendResult.mark,
    });
  } else {
    await failExternalEffect({
      pool: activePool,
      claim,
      errorCode: "MYDATA_PROVIDER_REJECTED",
    });
  }

  const now = Date.now();
  await appendTransmission(db, {
    organizationId: orgId,
    invoicePublicId: invoice.publicId,
    direction: "send",
    status: sendResult.ok ? "success" : "failed",
    environment: creds?.environment ?? "mock",
    mark: sendResult.mark,
    uid: sendResult.uid,
    qrUrl: sendResult.qrUrl,
    errorMessage: sendResult.errors?.join("; "),
    requestPayload: xml,
    responsePayload: sendResult.rawResponse,
    createdAt: now,
    createdByUserId: session.userId,
  });

  await db
    .update(invoices)
    .set(
      sendResult.ok
        ? {
            mydataStatus: "submitted",
            mydataMark: sendResult.mark,
            mydataUid: sendResult.uid,
            mydataQrUrl: sendResult.qrUrl,
            mydataSubmittedAt: now,
            mydataError: null,
            updatedAt: now,
          }
        : {
            mydataStatus: "failed",
            mydataError: sendResult.errors?.join("; ")?.slice(0, 2000),
            updatedAt: now,
          },
    )
    .where(eq(invoices.id, invoice.id));

  if (!sendResult.ok) {
    // Persisted the failure for the audit trail; surface it to the caller.
    const result = { status: "failed", errors: sendResult.errors };
    await writeMutationReceipt(db, {
      organizationId: orgId,
      clientMutationId: args.clientMutationId,
      deviceId: args.deviceId,
      result,
      entityKinds: ["invoices"],
      touchedSyncIds: [String(invoice.syncId ?? invoice.publicId)],
    });
    throw new HttpError(502, sendResult.errors?.[0] ?? "myDATA transmission failed");
  }

  const result = {
    status: "submitted",
    mark: sendResult.mark,
    uid: sendResult.uid,
    qrUrl: sendResult.qrUrl,
  };
  await writeMutationReceipt(db, {
    organizationId: orgId,
    clientMutationId: args.clientMutationId,
    deviceId: args.deviceId,
    result,
    entityKinds: ["invoices"],
    touchedSyncIds: [String(invoice.syncId ?? invoice.publicId)],
  });
  const after = await loadInvoice(db, orgId, invoice.publicId);
  await logEntityActivity(
    { db, session, args },
    { action: "update", entityType: "invoice", before: invoice, after },
  );
  return result;
};

/** Cancel a registered document at ΑΑΔΕ (owner/admin). */
const cancelInvoice: RpcHandler = async ({ db, env, session, args, pool }) => {
  const orgId = session.organizationId;
  const clientMutationId = requireClientMutationId(args);
  requireTransmissionReady(env);
  if (!MANAGE_ROLES.has(session.role)) {
    throw new HttpError(403, "Owner or admin role required");
  }
  const receipt = await getMutationReceipt(db, orgId, args.clientMutationId);
  if (receipt) return receipt.result;

  const invoice = await loadInvoice(db, orgId, String(args.id));
  if (!invoice || invoice.deletedAt != null) {
    throw new HttpError(404, "Invoice not found");
  }
  if (!invoice.mydataMark) {
    throw new HttpError(409, "This document has not been transmitted");
  }
  if (invoice.mydataStatus === "cancelled") {
    return { status: "cancelled", mark: invoice.mydataMark };
  }

  const creds = await loadCredentials(db, orgId);
  if (!creds && env.MYDATA_MOCK !== "true") {
    throw new HttpError(400, "Configure myDATA credentials first");
  }
  const fallbackCreds: MydataCredentials =
    creds ?? { aadeUserId: "mock", subscriptionKey: "mock", environment: "sandbox" };
  const activePool = pool ?? createPool(env);
  const claim = await beginExternalEffect({
    pool: activePool,
    scopeType: "organization",
    scopeId: orgId,
    operation: "mydata.cancelInvoice",
    provider: "aade-mydata",
    clientMutationId,
    providerIdempotencyKey: `mydata-cancel:${orgId}:${invoice.publicId}:${invoice.mydataMark}`,
    request: {
      invoicePublicId: invoice.publicId,
      mark: invoice.mydataMark,
      environment: fallbackCreds.environment,
    },
    actorUserId: session.userId,
  });

  if (claim.kind === "confirmed") {
    const now = Date.now();
    await db
      .update(invoices)
      .set({ mydataStatus: "cancelled", mydataError: null, updatedAt: now })
      .where(eq(invoices.id, invoice.id));
    const result = { status: "cancelled", mark: invoice.mydataMark };
    await writeMutationReceipt(db, {
      organizationId: orgId,
      clientMutationId: args.clientMutationId,
      deviceId: args.deviceId,
      result,
      entityKinds: ["invoices"],
      touchedSyncIds: [String(invoice.syncId ?? invoice.publicId)],
    });
    return result;
  }

  let cancelResult: Awaited<ReturnType<typeof cancelInvoiceAtAade>>;
  try {
    cancelResult = await cancelInvoiceAtAade(
      env,
      fallbackCreds,
      invoice.mydataMark,
    );
  } catch (error) {
    await markExternalEffectUnknown({
      pool: activePool,
      claim,
      errorCode: externalErrorCode(error, "MYDATA_CANCEL"),
    });
    const now = Date.now();
    await appendTransmission(db, {
      organizationId: orgId,
      invoicePublicId: invoice.publicId,
      direction: "cancel",
      status: "unknown_reconcile",
      environment: creds?.environment ?? "mock",
      mark: invoice.mydataMark,
      errorMessage: "Provider outcome unknown; reconciliation required",
      createdAt: now,
      createdByUserId: session.userId,
    });
    await db
      .update(invoices)
      .set({
        mydataStatus: "pending",
        mydataError: "Provider outcome unknown; reconciliation required",
        updatedAt: now,
      })
      .where(eq(invoices.id, invoice.id));
    throw externalOutcomeUnknown(claim, error);
  }

  if (cancelResult.ok) {
    await confirmExternalEffect({
      pool: activePool,
      claim,
      providerResultId: cancelResult.mark,
    });
  } else {
    await failExternalEffect({
      pool: activePool,
      claim,
      errorCode: "MYDATA_CANCEL_REJECTED",
    });
  }

  const now = Date.now();
  await appendTransmission(db, {
    organizationId: orgId,
    invoicePublicId: invoice.publicId,
    direction: "cancel",
    status: cancelResult.ok ? "success" : "failed",
    environment: creds?.environment ?? "mock",
    mark: cancelResult.mark,
    errorMessage: cancelResult.errors?.join("; "),
    responsePayload: cancelResult.rawResponse,
    createdAt: now,
    createdByUserId: session.userId,
  });
  if (!cancelResult.ok) {
    throw new HttpError(502, cancelResult.errors?.[0] ?? "myDATA cancellation failed");
  }

  await db
    .update(invoices)
    .set({ mydataStatus: "cancelled", mydataError: null, updatedAt: now })
    .where(eq(invoices.id, invoice.id));
  const result = { status: "cancelled", mark: invoice.mydataMark };
  await writeMutationReceipt(db, {
    organizationId: orgId,
    clientMutationId: args.clientMutationId,
    deviceId: args.deviceId,
    result,
    entityKinds: ["invoices"],
    touchedSyncIds: [String(invoice.syncId ?? invoice.publicId)],
  });
  const after = await loadInvoice(db, orgId, invoice.publicId);
  await logEntityActivity(
    { db, session, args },
    { action: "update", entityType: "invoice", before: invoice, after },
  );
  return result;
};

/** Transmission attempts for one document (audit view). */
const listTransmissions: RpcHandler = async ({ db, session, args }) => {
  const rows = await db
    .select({
      id: mydataTransmissions.id,
      invoicePublicId: mydataTransmissions.invoicePublicId,
      direction: mydataTransmissions.direction,
      status: mydataTransmissions.status,
      environment: mydataTransmissions.environment,
      mark: mydataTransmissions.mark,
      errorMessage: mydataTransmissions.errorMessage,
      createdAt: mydataTransmissions.createdAt,
    })
    .from(mydataTransmissions)
    .where(
      and(
        eq(mydataTransmissions.organizationId, session.organizationId),
        eq(mydataTransmissions.invoicePublicId, normalizePublicId(String(args.id))),
      ),
    )
    .orderBy(desc(mydataTransmissions.createdAt))
    .limit(50);
  return rows;
};

export const mydataHandlers: Record<string, RpcHandler> = {
  "mydata.getSettings": getSettings,
  "mydata.saveCredentials": saveCredentials,
  "mydata.submitInvoice": submitInvoice,
  "mydata.cancelInvoice": cancelInvoice,
  "mydata.listTransmissions": listTransmissions,
};

export const mydataMutations = [
  "mydata.saveCredentials",
  "mydata.submitInvoice",
  "mydata.cancelInvoice",
];
