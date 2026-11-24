// Per-org daily token budget for B.R.O. Server-enforced so a client can't
// bypass it. One row per (org, user, UTC day); the budget is checked before a
// turn starts and incremented after each Anthropic response.
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { agentUsage } from "../db/schema";
import type { Env } from "../types";

export const DEFAULT_DAILY_TOKEN_BUDGET = 2_000_000;

export const dailyBudget = (env: Env): number => {
  const n = Number(env.BRO_DAILY_TOKEN_BUDGET);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_TOKEN_BUDGET;
};

// UTC day bucket. `now` is injected so tests/handlers stay deterministic.
export const utcDay = (now: number): string =>
  new Date(now).toISOString().slice(0, 10);

export async function tokensUsedToday(
  db: Db,
  organizationId: string,
  userId: string,
  now: number,
): Promise<number> {
  const rows = await db
    .select()
    .from(agentUsage)
    .where(
      and(
        eq(agentUsage.organizationId, organizationId),
        eq(agentUsage.userId, userId),
        eq(agentUsage.day, utcDay(now)),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return 0;
  return Number(row.inputTokens ?? 0) + Number(row.outputTokens ?? 0);
}

// The B.R.O. budget gate: the per-org daily token cap.
export async function overBudget(
  env: Env,
  db: Db,
  organizationId: string,
  userId: string,
  now: number,
): Promise<{ over: boolean; reason: "credits" | "daily" }> {
  const used = await tokensUsedToday(db, organizationId, userId, now);
  return { over: used >= dailyBudget(env), reason: "daily" };
}

export async function recordUsage(
  db: Db,
  env: Env,
  organizationId: string,
  userId: string,
  now: number,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  const day = utcDay(now);
  // Upsert-and-increment so concurrent turns don't clobber the counter.
  await db
    .insert(agentUsage)
    .values({
      organizationId,
      userId,
      day,
      inputTokens,
      outputTokens,
      requestCount: 1,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [agentUsage.organizationId, agentUsage.userId, agentUsage.day],
      set: {
        inputTokens: sql`${agentUsage.inputTokens} + ${inputTokens}`,
        outputTokens: sql`${agentUsage.outputTokens} + ${outputTokens}`,
        requestCount: sql`${agentUsage.requestCount} + 1`,
        updatedAt: now,
      },
    });
}
