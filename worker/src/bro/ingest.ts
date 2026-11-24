// Bulk document ingestion pipeline (any number of receipts/invoices):
//   1. create job (files referenced from R2)
//   2. step: extract a small batch per HTTP call (client keeps stepping —
//      each request stays bounded, progress survives refresh)
//   3. consolidate: pure code — dedupe suppliers across documents AND against
//      the DB, dedupe bills against existing orders, match items to inventory
//   4. apply: run approved rows through the SAME write handlers, in dependency
//      order, with cmids frozen at plan time (idempotent re-apply)
import { and, eq, isNull } from "drizzle-orm";
import type { Pool } from "@neondatabase/serverless";
import type { Db } from "../db/client";
import type { Env } from "../types";
import type { OrgSession } from "../session";
import { rpcHandlers } from "../routes/registry";
import {
  agentJobs,
  agentMessages,
  inventoryItems,
  inventorySuppliers,
  purchaseOrders,
} from "../db/schema";
import { extractDocument, type Extraction } from "./extract";
import { recordUsage, overBudget } from "./usage";
import { broKeyPrefix } from "./attachments";

export const INGEST_MAX_FILES = 60;
const EXTRACT_BATCH = 4;

// ── job shapes (stored in jsonb) ────────────────────────────────────────────
export interface JobFile {
  key: string;
  name: string;
  mime: string;
  size: number;
  status: "pending" | "extracted" | "failed";
  extraction?: Extraction;
  error?: string;
}

export interface PlanSupplier {
  ref: string; // "S0", "S1", …
  action: "create" | "reuse";
  name: string;
  taxId?: string | null;
  taxOffice?: string | null;
  existingId?: string; // SUP-… when action === "reuse"
  cmid: string;
}
export interface PlanBill {
  idx: number;
  supplierRef: string;
  docNumber?: string | null;
  date: string;
  amount: number;
  status: "paid" | "unpaid" | "partial";
  fileName: string;
  duplicate?: boolean; // an existing order already matches — default OFF
  cmid: string;
}
export interface PlanItem {
  idx: number;
  action: "create" | "restock";
  sku?: string | null;
  name: string;
  quantity: number;
  unitCost?: number | null;
  existingId?: string; // ITM-… when action === "restock"
  cmid: string;
  movementSyncId?: string; // idempotency key for restock movements
}
export interface IngestPlan {
  suppliers: PlanSupplier[];
  bills: PlanBill[];
  items: PlanItem[];
  warnings: string[];
}

export interface IngestDecisions {
  suppliers?: Record<string, boolean>;
  bills?: Record<number, boolean>;
  items?: Record<number, boolean>;
}

// ── helpers ─────────────────────────────────────────────────────────────────
const normTax = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
const normName = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const movPublicId = () =>
  "MOV-" + crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();

const broSession = (session: OrgSession): OrgSession => {
  const base = session.user?.name || session.user?.email || "User";
  return { ...session, user: { ...session.user, name: `${base} (B.R.O.)` } };
};

async function runHandler(
  deps: { db: Db; env: Env; pool: Pool; session: OrgSession },
  rpc: string,
  args: Record<string, unknown>,
): Promise<{ ok: boolean; result: unknown; error?: string }> {
  try {
    const result = await rpcHandlers[rpc]({
      db: deps.db,
      env: deps.env,
      pool: deps.pool,
      session: broSession(deps.session),
      args,
    } as never);
    return { ok: true, result };
  } catch (err) {
    return { ok: false, result: null, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── job CRUD ────────────────────────────────────────────────────────────────
export async function createIngestJob(
  db: Db,
  session: OrgSession,
  conversationId: string | null,
  instruction: string,
  files: Array<{ key: string; name: string; mime: string; size: number }>,
  now: number,
): Promise<{ ok: true; jobId: string } | { ok: false; error: string }> {
  if (files.length === 0) return { ok: false, error: "No files." };
  if (files.length > INGEST_MAX_FILES) {
    return { ok: false, error: `At most ${INGEST_MAX_FILES} files per import.` };
  }
  for (const f of files) {
    if (!f.key.startsWith(broKeyPrefix(session.organizationId)) || f.key.includes("..")) {
      return { ok: false, error: "Invalid file reference." };
    }
  }
  const jobId = crypto.randomUUID();
  const jobFiles: JobFile[] = files.map((f) => ({ ...f, status: "pending" }));
  await db.insert(agentJobs).values({
    id: jobId,
    organizationId: session.organizationId,
    userId: session.userId,
    conversationId,
    status: "extracting",
    instruction: instruction.slice(0, 2000) || null,
    files: jobFiles,
    createdAt: now,
    updatedAt: now,
  });
  return { ok: true, jobId };
}

export async function loadJob(db: Db, session: OrgSession, jobId: string) {
  const rows = await db
    .select()
    .from(agentJobs)
    .where(
      and(
        eq(agentJobs.id, jobId),
        eq(agentJobs.organizationId, session.organizationId),
        eq(agentJobs.userId, session.userId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// ── step: extract the next batch, then build the plan when done ────────────
export async function stepIngestJob(
  deps: { db: Db; env: Env; pool: Pool; session: OrgSession; bucket: R2Bucket },
  jobId: string,
  now: number,
): Promise<{ ok: boolean; error?: string; job?: typeof agentJobs.$inferSelect }> {
  const { db, env, session } = deps;
  const job = await loadJob(db, session, jobId);
  if (!job) return { ok: false, error: "Job not found." };
  if (job.status !== "extracting") return { ok: true, job };

  const gate = await overBudget(env, db, session.organizationId, session.userId, now);
  if (gate.over) {
    return {
      ok: false,
      error:
        gate.reason === "credits"
          ? "You've used all your B.R.O. credits for this billing period. Top up or upgrade to keep going."
          : "Daily B.R.O. usage limit reached.",
    };
  }

  const files = job.files as JobFile[];
  const pending = files.filter((f) => f.status === "pending").slice(0, EXTRACT_BATCH);

  if (pending.length > 0) {
    await Promise.all(
      pending.map(async (file) => {
        const obj = await deps.bucket.get(file.key);
        if (!obj || obj.customMetadata?.orgId !== session.organizationId) {
          file.status = "failed";
          file.error = "File missing.";
          return;
        }
        const bytes = await obj.arrayBuffer();
        const res = await extractDocument(env, { name: file.name, mime: file.mime, bytes });
        await recordUsage(db, env, session.organizationId, session.userId, now, res.inputTokens, res.outputTokens);
        if (res.ok && res.extraction) {
          file.status = "extracted";
          file.extraction = res.extraction;
        } else {
          file.status = "failed";
          file.error = res.error ?? "Extraction failed.";
        }
      }),
    );
  }

  const allDone = files.every((f) => f.status !== "pending");
  let status = job.status;
  let plan = job.plan as IngestPlan | null;
  if (allDone) {
    plan = await buildPlan(db, session.organizationId, files);
    status = "ready";
  }
  await db
    .update(agentJobs)
    .set({ files, plan, status, updatedAt: Date.now() })
    .where(eq(agentJobs.id, jobId));
  const fresh = await loadJob(db, session, jobId);
  return { ok: true, job: fresh! };
}

// ── consolidation ───────────────────────────────────────────────────────────
export async function buildPlan(
  db: Db,
  organizationId: string,
  files: JobFile[],
): Promise<IngestPlan> {
  const extracted = files.filter((f) => f.status === "extracted" && f.extraction);
  const warnings: string[] = [];
  for (const f of files) {
    if (f.status === "failed") warnings.push(`${f.name}: ${f.error ?? "failed"}`);
    for (const w of f.extraction?.warnings ?? []) warnings.push(`${f.name}: ${w}`);
  }

  // Existing org rows for matching.
  const existingSuppliers = await db
    .select()
    .from(inventorySuppliers)
    .where(and(eq(inventorySuppliers.organizationId, organizationId), isNull(inventorySuppliers.deletedAt)));
  const existingItems = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.organizationId, organizationId), isNull(inventoryItems.deletedAt)));
  const existingOrders = await db
    .select()
    .from(purchaseOrders)
    .where(and(eq(purchaseOrders.organizationId, organizationId), isNull(purchaseOrders.deletedAt)));

  const supByTax = new Map(existingSuppliers.filter((s) => normTax(s.taxId)).map((s) => [normTax(s.taxId), s]));
  const supByName = new Map(existingSuppliers.map((s) => [normName(s.companyName), s]));
  const itemBySku = new Map(existingItems.filter((i) => i.sku).map((i) => [normName(i.sku), i]));
  const itemByName = new Map(existingItems.map((i) => [normName(i.itemName), i]));

  // Suppliers: unique across documents by taxId, else by name.
  const suppliers: PlanSupplier[] = [];
  const supplierRefFor = new Map<string, string>(); // dedupe key → ref
  const refOfFile = new Map<string, string>(); // file key → supplier ref
  for (const f of extracted) {
    const ex = f.extraction!;
    const dedupeKey = normTax(ex.supplier.taxId) || `name:${normName(ex.supplier.name)}`;
    let ref = supplierRefFor.get(dedupeKey);
    if (!ref) {
      ref = `S${suppliers.length}`;
      supplierRefFor.set(dedupeKey, ref);
      const match =
        (normTax(ex.supplier.taxId) && supByTax.get(normTax(ex.supplier.taxId))) ||
        supByName.get(normName(ex.supplier.name));
      suppliers.push({
        ref,
        action: match ? "reuse" : "create",
        name: ex.supplier.name,
        taxId: ex.supplier.taxId ?? null,
        taxOffice: ex.supplier.taxOffice ?? null,
        existingId: match ? (match.publicId as string) : undefined,
        cmid: crypto.randomUUID(),
      });
    }
    refOfFile.set(f.key, ref);
  }

  // Bills: one per document; flag likely duplicates of existing orders.
  const bills: PlanBill[] = extracted.map((f, i) => {
    const ex = f.extraction!;
    const ref = refOfFile.get(f.key)!;
    const planSup = suppliers.find((s) => s.ref === ref)!;
    const date = ex.document.date ?? new Date().toISOString().slice(0, 10);
    const amount = ex.document.total;
    const duplicate =
      planSup.action === "reuse" &&
      existingOrders.some(
        (o) =>
          o.supplierId === planSup.existingId &&
          Math.abs(Number(o.totalAmount ?? 0) - amount) < 0.01 &&
          String(o.orderDate) === date,
      );
    return {
      idx: i,
      supplierRef: ref,
      docNumber: ex.document.number ?? null,
      date,
      amount,
      status: ex.document.paymentStatus ?? "unpaid",
      fileName: f.name,
      duplicate: duplicate || undefined,
      cmid: crypto.randomUUID(),
    };
  });

  // Items: aggregate identical products across documents; match inventory.
  const itemAgg = new Map<string, PlanItem>();
  for (const f of extracted) {
    for (const line of f.extraction!.items) {
      const key = normName(line.sku) || `name:${normName(line.description)}`;
      const match =
        (line.sku && itemBySku.get(normName(line.sku))) || itemByName.get(normName(line.description));
      const existing = itemAgg.get(key);
      if (existing) {
        existing.quantity += line.quantity;
        if (line.unitPrice != null) existing.unitCost = line.unitPrice;
      } else {
        itemAgg.set(key, {
          idx: itemAgg.size,
          action: match ? "restock" : "create",
          sku: line.sku ?? null,
          name: line.description,
          quantity: line.quantity,
          unitCost: line.unitPrice ?? null,
          existingId: match ? (match.publicId as string) : undefined,
          cmid: crypto.randomUUID(),
          movementSyncId: match ? movPublicId() : undefined,
        });
      }
    }
  }

  return { suppliers, bills, items: [...itemAgg.values()], warnings };
}

// ── apply ───────────────────────────────────────────────────────────────────
export interface ApplyOutcome {
  suppliers: Array<{ ref: string; name: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
  bills: Array<{ idx: number; fileName: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
  items: Array<{ idx: number; name: string; ok: boolean; id?: string; skipped?: boolean; error?: string }>;
}

export async function applyIngestJob(
  deps: { db: Db; env: Env; pool: Pool; session: OrgSession },
  jobId: string,
  decisions: IngestDecisions,
): Promise<{ ok: boolean; error?: string; job?: typeof agentJobs.$inferSelect }> {
  const { db, session } = deps;
  const job = await loadJob(db, session, jobId);
  if (!job) return { ok: false, error: "Job not found." };
  if (job.status !== "ready" && job.status !== "applying") {
    return { ok: false, error: `Job is ${job.status}.` };
  }
  const plan = job.plan as IngestPlan | null;
  if (!plan) return { ok: false, error: "No plan." };

  await db.update(agentJobs).set({ status: "applying", updatedAt: Date.now() }).where(eq(agentJobs.id, jobId));

  const approved = {
    supplier: (ref: string) => decisions.suppliers?.[ref] !== false,
    bill: (idx: number) => decisions.bills?.[idx] !== false,
    item: (idx: number) => decisions.items?.[idx] !== false,
  };

  const outcome: ApplyOutcome = { suppliers: [], bills: [], items: [] };
  const supplierIds = new Map<string, string>(); // ref → SUP-…

  // 1. suppliers (creates run; reuses just resolve)
  for (const s of plan.suppliers) {
    if (s.action === "reuse" && s.existingId) {
      supplierIds.set(s.ref, s.existingId);
      outcome.suppliers.push({ ref: s.ref, name: s.name, ok: true, id: s.existingId, skipped: true });
      continue;
    }
    if (!approved.supplier(s.ref)) {
      outcome.suppliers.push({ ref: s.ref, name: s.name, ok: false, skipped: true });
      continue;
    }
    const res = await runHandler(deps, "inventory.upsertInventorySupplier", {
      name: s.name,
      taxId: s.taxId || undefined,
      taxOffice: s.taxOffice || undefined,
      clientMutationId: s.cmid,
    });
    const id = res.ok ? String((res.result as { id?: string })?.id ?? "") : undefined;
    if (res.ok && id) supplierIds.set(s.ref, id);
    outcome.suppliers.push({ ref: s.ref, name: s.name, ok: res.ok, id, error: res.error });
  }

  // 2. bills (need a resolved supplier)
  for (const b of plan.bills) {
    // Duplicates are opt-IN (must be explicitly approved); everything else is
    // opt-OUT (applied unless declined).
    const billApproved = b.duplicate
      ? decisions.bills?.[b.idx] === true
      : approved.bill(b.idx);
    if (!billApproved) {
      outcome.bills.push({ idx: b.idx, fileName: b.fileName, ok: false, skipped: true });
      continue;
    }
    const supplierId = supplierIds.get(b.supplierRef);
    if (!supplierId) {
      outcome.bills.push({ idx: b.idx, fileName: b.fileName, ok: false, error: "Supplier was not created." });
      continue;
    }
    const res = await runHandler(deps, "purchaseOrders.upsertCoreSupplierOrder", {
      supplierId,
      amount: b.amount,
      status: b.status,
      date: b.date,
      clientMutationId: b.cmid,
    });
    outcome.bills.push({
      idx: b.idx,
      fileName: b.fileName,
      ok: res.ok,
      id: res.ok ? String((res.result as { id?: string })?.id ?? "") : undefined,
      error: res.error,
    });
  }

  // 3. items (create with initial stock, or restock existing)
  for (const it of plan.items) {
    if (!approved.item(it.idx)) {
      outcome.items.push({ idx: it.idx, name: it.name, ok: false, skipped: true });
      continue;
    }
    if (it.action === "create") {
      const res = await runHandler(deps, "inventory.upsertInventoryItem", {
        sku: it.sku || it.name.slice(0, 60).toUpperCase().replace(/\s+/g, "-"),
        name: it.name,
        costPrice: it.unitCost ?? undefined,
        currentStock: it.quantity,
        trackStock: true,
        clientMutationId: it.cmid,
      });
      outcome.items.push({
        idx: it.idx,
        name: it.name,
        ok: res.ok,
        id: res.ok ? String((res.result as { id?: string })?.id ?? "") : undefined,
        error: res.error,
      });
    } else {
      const res = await runHandler(deps, "inventory.createStockMovement", {
        itemId: it.existingId,
        movementType: "in",
        quantity: it.quantity,
        unitCost: it.unitCost ?? undefined,
        syncId: it.movementSyncId,
        referenceType: "bro-import",
        clientMutationId: it.cmid,
      });
      outcome.items.push({ idx: it.idx, name: it.name, ok: res.ok, id: it.existingId, error: res.error });
    }
  }

  const failed =
    outcome.suppliers.some((r) => !r.ok && !r.skipped) ||
    outcome.bills.some((r) => !r.ok && !r.skipped) ||
    outcome.items.some((r) => !r.ok && !r.skipped);

  await db
    .update(agentJobs)
    .set({ status: failed ? "done" : "done", result: outcome, updatedAt: Date.now() })
    .where(eq(agentJobs.id, jobId));

  // Leave a note in the conversation so B.R.O. has context for follow-ups.
  if (job.conversationId) {
    const created = (rows: Array<{ ok: boolean; skipped?: boolean }>) =>
      rows.filter((r) => r.ok && !r.skipped).length;
    const summary = `Bulk import completed for ${plan.bills.length} document(s): ${created(outcome.suppliers)} supplier(s) created, ${created(outcome.bills)} bill(s) recorded, ${created(outcome.items)} inventory change(s) applied. Failures/skips: suppliers ${outcome.suppliers.filter((r) => !r.ok && !r.skipped).length}, bills ${outcome.bills.filter((r) => !r.ok && !r.skipped).length}, items ${outcome.items.filter((r) => !r.ok && !r.skipped).length}.`;
    await db.insert(agentMessages).values({
      id: crypto.randomUUID(),
      conversationId: job.conversationId,
      organizationId: session.organizationId,
      role: "assistant",
      content: [{ type: "text", text: summary }],
      createdAt: Date.now(),
    });
  }

  const fresh = await loadJob(db, session, jobId);
  return { ok: true, job: fresh! };
}
