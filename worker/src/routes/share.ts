// Customer share-links (Tier 1 #8, share-links scope). A tokenized public URL
// per document — the token IS the capability:
//
//  - QUOTES: the customer opens /share/<token>, sees the offer, and can
//    ACCEPT (converts to a customer sale via the existing idempotent
//    quotes.convertToSale handler) or DECLINE — attributed in History as
//    "Customer (share link)". Responses only apply while the quote is 'sent'.
//  - INVOICES: read-only sanitized snapshot (the SPA renders/downloads the
//    PDF client-side, IRIS payment QR included in the snapshot).
//
// Public surface = two rate-limited endpoints under /api/share/* that expose
// ONLY the sanitized document payload for a live token (revocable, optional
// expiry). Link management is normal org-scoped RPC (editor+).
import { and, eq, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import type { Pool } from "@neondatabase/serverless";
import { createPool, getDb, type Db } from "../db/client";
import { invoices, quotes, shareLinks, type ShareLink } from "../db/schema";
import { allocatePublicId, safeNormalizePublicId } from "../lib/publicIds";
import {
  buildCreateSyncFields,
} from "../lib/sync";
import { runOrgMutation } from "../lib/mutation-executor";
import {
  atomicVersionIncrement,
  lockMutationResources,
  resolveConditionalWrite,
} from "../lib/mutation-races";
import { HttpError, type OrgSession } from "../session";
import type { Env } from "../types";
import { quoteHandlers } from "./quotes";
import type { RpcHandler } from "./types";

const ENTITY_TYPES = new Set(["quote", "invoice"]);
const DEFAULT_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days

function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function linkAlive(link: ShareLink, now: number): boolean {
  if (link.deletedAt != null || link.revokedAt != null) return false;
  if (link.expiresAt != null && link.expiresAt < now) return false;
  return true;
}

async function findByToken(db: Db, token: string): Promise<ShareLink | null> {
  if (!token || token.length < 16 || token.length > 64) return null;
  const rows = await db.select().from(shareLinks).where(eq(shareLinks.token, token)).limit(1);
  return rows[0] ?? null;
}

// ── sanitized public payloads ────────────────────────────────────────────────

async function quotePayload(db: Db, link: ShareLink) {
  const [quote] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.organizationId, link.organizationId), eq(quotes.publicId, link.entityPublicId)))
    .limit(1);
  if (!quote || quote.deletedAt != null) return null;
  const { quoteItems, customers } = await import("../db/schema");
  const items = await db
    .select()
    .from(quoteItems)
    .where(and(eq(quoteItems.organizationId, link.organizationId), eq(quoteItems.quotePublicId, quote.publicId)));
  let customerName: string | null = null;
  if (quote.customerPublicId) {
    const [cust] = await db
      .select({ companyName: customers.companyName, fullName: customers.fullName })
      .from(customers)
      .where(and(eq(customers.organizationId, link.organizationId), eq(customers.publicId, quote.customerPublicId)))
      .limit(1);
    customerName = cust?.companyName || cust?.fullName || null;
  }
  return {
    type: "quote" as const,
    id: quote.publicId,
    status: quote.status,
    issueDate: quote.issueDate,
    validUntil: quote.validUntil,
    currency: quote.currency,
    customerName,
    subtotal: Number(quote.subtotal ?? 0),
    vatAmount: Number(quote.vatAmount ?? 0),
    discountAmount: Number(quote.discountAmount ?? 0),
    total: Number(quote.total ?? 0),
    notes: quote.notes,
    items: items
      .filter((i) => i.deletedAt == null)
      .map((i) => ({
        name: i.name,
        quantity: Number(i.quantity ?? 0),
        unitPrice: Number(i.unitPrice ?? 0),
        discountAmount: Number(i.discountAmount ?? 0),
        vatRate: Number(i.vatRate ?? 0),
        lineTotal: Number(i.lineTotal ?? 0),
      })),
  };
}

async function invoicePayload(db: Db, link: ShareLink) {
  const [doc] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.organizationId, link.organizationId), eq(invoices.publicId, link.entityPublicId)))
    .limit(1);
  if (!doc || doc.deletedAt != null) return null;
  // The full snapshot minus internal ids/state — exactly what the client PDF
  // renderer consumes, plus the myDATA QR when present.
  return {
    type: "invoice" as const,
    id: doc.publicId,
    documentKind: doc.documentKind,
    documentNumber: doc.documentNumber,
    series: doc.series,
    cancelled: doc.cancelledAt != null,
    template: doc.template,
    language: doc.language,
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    currency: doc.currency,
    paymentMethod: doc.paymentMethod,
    issuerSnapshot: doc.issuerSnapshot,
    customerSnapshot: doc.customerSnapshot,
    lineItems: doc.lineItems,
    totals: doc.totals,
    labels: doc.labels,
    notes: doc.notes,
    mydataQrUrl: doc.mydataQrUrl ?? null,
  };
}

async function buildPayload(db: Db, link: ShareLink) {
  return link.entityType === "quote" ? quotePayload(db, link) : invoicePayload(db, link);
}

// ── public endpoints (token = capability; rate-limited in index.ts) ─────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type App = Hono<{ Bindings: Env; Variables: { pool: Pool } }>;

export function registerShareRoutes(app: App) {
  app.get("/api/share/:token", async (c) => {
    const db = getDb(c.env);
    const link = await findByToken(db, c.req.param("token"));
    const now = Date.now();
    if (!link || !linkAlive(link, now)) return c.json({ error: "This link is no longer available" }, 404);
    const payload = await buildPayload(db, link);
    if (!payload) return c.json({ error: "This link is no longer available" }, 404);
    // Fire-and-forget view telemetry (never blocks the read).
    c.executionCtx.waitUntil(
      db
        .update(shareLinks)
        .set({ lastViewedAt: now, viewCount: (link.viewCount ?? 0) + 1 })
        .where(eq(shareLinks.id, link.id))
        .then(() => undefined)
        .catch(() => undefined),
    );
    return c.json(payload);
  });

  // Customer response on a shared QUOTE: accept converts to a sale via the
  // existing idempotent handler; decline stamps the status. Only while 'sent'.
  app.post("/api/share/:token/respond", async (c) => {
    const db = getDb(c.env);
    const link = await findByToken(db, c.req.param("token"));
    if (!link || !linkAlive(link, Date.now())) return c.json({ error: "This link is no longer available" }, 404);
    if (link.entityType !== "quote") return c.json({ error: "This document does not take responses" }, 400);

    const body = (await c.req.json().catch(() => ({}))) as { action?: unknown };
    const action = body.action === "accept" || body.action === "decline" ? body.action : null;
    if (!action) return c.json({ error: "Action must be accept or decline" }, 400);

    const [quote] = await db
      .select()
      .from(quotes)
      .where(and(eq(quotes.organizationId, link.organizationId), eq(quotes.publicId, link.entityPublicId)))
      .limit(1);
    if (!quote || quote.deletedAt != null) return c.json({ error: "This link is no longer available" }, 404);
    if (quote.status === "accepted") return c.json({ status: "accepted", alreadyResponded: true });
    if (quote.status === "declined") return c.json({ status: "declined", alreadyResponded: true });
    if (quote.status !== "sent") return c.json({ error: "This offer is not open for responses" }, 409);

    // Synthetic org session: the token is the capability; the action is
    // attributed to the customer in History via the display name.
    const session: OrgSession = {
      userId: link.createdByUserId ?? "share-link",
      organizationId: link.organizationId,
      role: "editor",
      user: {
        id: link.createdByUserId ?? "share-link",
        email: "share-link",
        name: "Customer (share link)",
      },
    };
    const cmid = `share-${link.token.slice(0, 12)}-${action}`; // idempotent per link+action
    const ctx = {
      db,
      env: c.env,
      auth: null as never,
      headers: c.req.raw.headers,
      session,
      pool: c.get("pool"),
    };
    if (action === "accept") {
      const result = (await quoteHandlers["quotes.convertToSale"]({
        ...ctx,
        args: { id: quote.publicId, clientMutationId: cmid },
      })) as { status?: string };
      return c.json({ status: result?.status ?? "accepted" });
    }
    await quoteHandlers["quotes.updateQuoteStatus"]({
      ...ctx,
      args: { id: quote.publicId, status: "declined", clientMutationId: cmid },
    });
    return c.json({ status: "declined" });
  });
}

// ── org-scoped link management (RPC) ─────────────────────────────────────────

function linkResponse(row: ShareLink) {
  return {
    id: row.publicId,
    token: row.token,
    url: `/share/${row.token}`,
    entityType: row.entityType,
    entityId: row.entityPublicId,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    lastViewedAt: row.lastViewedAt,
    viewCount: row.viewCount ?? 0,
    createdAt: row.createdAt,
  };
}

const listLinks: RpcHandler = async ({ db, session, args }) => {
  const orgId = session.organizationId;
  const entityId = safeNormalizePublicId(args.entityId);
  const rows = await db
    .select()
    .from(shareLinks)
    .where(and(eq(shareLinks.organizationId, orgId), isNull(shareLinks.deletedAt)));
  return rows
    .filter((r) => !entityId || r.entityPublicId === entityId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(linkResponse);
};

/** Create (or reuse the live) share link for a quote/invoice (editor+). */
const createLink: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;

  const entityType = String(args.entityType ?? "");
  if (!ENTITY_TYPES.has(entityType)) throw new HttpError(400, "Unknown share type");
  const entityId = safeNormalizePublicId(args.entityId);
  if (!entityId) throw new HttpError(400, "A document is required");

  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "share.createLink",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "not-applicable",
          externalEffects: "none",
        },
      },
      async ({ tx }) => {
        await lockMutationResources(tx, [
          { table: entityType === "quote" ? "quotes" : "invoices", publicId: entityId },
          { table: "share_links", publicId: `${entityType}:${entityId}` },
        ]);
        const table = entityType === "quote" ? quotes : invoices;
        const [doc] = await tx
          .select({ publicId: table.publicId, deletedAt: table.deletedAt })
          .from(table)
          .where(
            and(
              eq(table.organizationId, orgId),
              eq(table.publicId, entityId),
            ),
          )
          .limit(1);
        if (!doc || doc.deletedAt != null) {
          throw new HttpError(404, "Document not found");
        }
        const now = Date.now();
        const existing = (
          await tx
            .select()
            .from(shareLinks)
            .where(
              and(
                eq(shareLinks.organizationId, orgId),
                eq(shareLinks.entityType, entityType),
                eq(shareLinks.entityPublicId, entityId),
                isNull(shareLinks.deletedAt),
              ),
            )
        ).find((row) => linkAlive(row, now));
        let row = existing ?? null;
        if (!row) {
          const publicId = await allocatePublicId(
            "shareLinks",
            async (candidate) =>
              Boolean(
                (
                  await tx
                    .select({ id: shareLinks.id })
                    .from(shareLinks)
                    .where(
                      and(
                        eq(shareLinks.organizationId, orgId),
                        eq(shareLinks.publicId, candidate),
                      ),
                    )
                    .limit(1)
                )[0],
              ),
          );
          await tx.insert(shareLinks).values({
            organizationId: orgId,
            publicId,
            token: randomToken(),
            entityType,
            entityPublicId: entityId,
            expiresAt: now + DEFAULT_TTL_MS,
            viewCount: 0,
            createdByUserId: userId,
            createdAt: now,
            ...buildCreateSyncFields({ now, userId }),
          });
          row = (
            await tx
              .select()
              .from(shareLinks)
              .where(
                and(
                  eq(shareLinks.organizationId, orgId),
                  eq(shareLinks.publicId, publicId),
                ),
              )
              .limit(1)
          )[0]!;
        }
        return {
          result: linkResponse(row),
          entityKinds: ["share_links"],
          touchedSyncIds: [String(row.syncId ?? row.publicId)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

const revokeLink: RpcHandler = async ({ env, pool, session, args }) => {
  const { organizationId: orgId, userId } = session;
  const id = safeNormalizePublicId(args.id);
  if (!id) throw new HttpError(400, "A share link is required");
  const activePool = pool ?? createPool(env);
  try {
    return await runOrgMutation(
      {
        pool: activePool,
        organizationId: orgId,
        operationName: "share.revokeLink",
        clientMutationId: String(args.clientMutationId ?? ""),
        request: args,
        expectedVersion: args.expectedVersion,
        deviceId: args.deviceId,
        actorUserId: userId,
        policy: {
          isolation: "serializable",
          versionPolicy: "optional",
          externalEffects: "none",
        },
      },
      async ({ tx, expectedVersion }) => {
        await lockMutationResources(tx, [
          { table: "share_links", publicId: id },
        ]);
        const loadCurrent = async () =>
          (
            await tx
              .select()
              .from(shareLinks)
              .where(
                and(
                  eq(shareLinks.organizationId, orgId),
                  eq(shareLinks.publicId, id),
                ),
              )
              .limit(1)
          )[0] ?? null;
        const existing = await loadCurrent();
        if (existing && existing.deletedAt == null && existing.revokedAt == null) {
          const updated = await tx
            .update(shareLinks)
            .set({
              revokedAt: Date.now(),
              version: atomicVersionIncrement(shareLinks.version),
              updatedAt: Date.now(),
              updatedByUserId: userId,
            })
            .where(
              expectedVersion == null
                ? and(
                    eq(shareLinks.id, existing.id),
                    eq(shareLinks.organizationId, orgId),
                    isNull(shareLinks.deletedAt),
                  )
                : and(
                    eq(shareLinks.id, existing.id),
                    eq(shareLinks.organizationId, orgId),
                    eq(shareLinks.version, expectedVersion),
                    isNull(shareLinks.deletedAt),
                  ),
            )
            .returning();
          if (expectedVersion != null) {
            await resolveConditionalWrite({
              updated,
              expectedVersion,
              loadCurrent,
              safeCurrent: (row) => ({
                ...linkResponse(row),
                version: row.version,
                deletedAt: row.deletedAt,
              }),
            });
          }
        }
        return {
          result: { success: true },
          entityKinds: ["share_links"],
          touchedSyncIds: [String(existing?.syncId ?? id)],
        };
      },
    );
  } finally {
    if (!pool) await activePool.end().catch(() => undefined);
  }
};

export const shareHandlers: Record<string, RpcHandler> = {
  "share.listLinks": listLinks,
  "share.createLink": createLink,
  "share.revokeLink": revokeLink,
};

export const shareMutations = ["share.createLink", "share.revokeLink"];
