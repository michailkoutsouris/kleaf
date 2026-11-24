// Regression for the prod 400 "tool_use ids without tool_result blocks" bug.
// Two parts:
//  (A) unit test of ensureToolResults (pure) — every dangling assistant
//      tool_use gets a tool_result before the API sees it;
//  (B) live repro over the real HTTP stack: seed a conversation whose last
//      stored message is a DANGLING assistant tool_use (writes proposed, never
//      confirmed), then POST a NEW chat message — it must NOT 400.
//   DATABASE_URL=... BASE=http://localhost:8787 bun scripts/bro-tooluse-consistency-test.ts
import { Pool } from "@neondatabase/serverless";
import { ensureToolResults } from "../src/bro/agent";

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};

// ── (A) ensureToolResults unit ───────────────────────────────────────────────
const idsOfResults = (m: any) =>
  (Array.isArray(m?.content) ? m.content : [])
    .filter((b: any) => b.type === "tool_result")
    .map((b: any) => b.tool_use_id);

// dangling assistant tool_use at the tail, followed by a plain user text
{
  const out = ensureToolResults([
    { role: "user", content: [{ type: "text", text: "hi" }] },
    { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "save_supplier", input: {} }, { type: "tool_use", id: "t2", name: "save_inventory_item", input: {} }] },
    { role: "user", content: [{ type: "text", text: "okay proceed" }] },
  ] as any);
  const merged = out[2];
  check("A1: dangling tool_use resolved into the following user message", idsOfResults(merged).sort().join(",") === "t1,t2", JSON.stringify(idsOfResults(merged)));
  check("A1: original user text preserved", (merged.content as any[]).some((b) => b.type === "text" && b.text === "okay proceed"));
}

// dangling assistant tool_use at the very end (no following message)
{
  const out = ensureToolResults([
    { role: "user", content: [{ type: "text", text: "hi" }] },
    { role: "assistant", content: [{ type: "tool_use", id: "z1", name: "save_supplier", input: {} }] },
  ] as any);
  check("A2: trailing dangling tool_use gets a synthetic user result", out.length === 3 && idsOfResults(out[2]).join(",") === "z1");
}

// partial coverage: one result present, one missing
{
  const out = ensureToolResults([
    { role: "assistant", content: [{ type: "tool_use", id: "p1", name: "x", input: {} }, { type: "tool_use", id: "p2", name: "y", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "p1", content: "ok" }] },
  ] as any);
  check("A3: partial coverage filled", idsOfResults(out[1]).sort().join(",") === "p1,p2", JSON.stringify(idsOfResults(out[1])));
}

// already-consistent: no change
{
  const input = [
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "x", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: "ok" }] },
  ];
  const out = ensureToolResults(input as any);
  check("A4: consistent history unchanged (length)", out.length === 2);
  check("A4: no duplicate synthetic result", idsOfResults(out[1]).join(",") === "c1");
}

// ── (B) live repro over HTTP ─────────────────────────────────────────────────
const BASE = process.env.BASE ?? "http://localhost:8787";
const ORIGIN = process.env.ORIGIN ?? "https://app.lmkorvin.com";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now();
const email = `bro-tuc-${stamp}@test.gr`;
const grab = (res: Response, prev = "") => {
  const jar = new Map<string, string>(prev.split("; ").filter(Boolean).map((c) => [c.split("=")[0], c]));
  for (const sc of res.headers.getSetCookie?.() ?? []) { const p = sc.split(";")[0]; jar.set(p.split("=")[0], p); }
  return [...jar.values()].join("; ");
};
let cookie = "";
let orgId = "";
const authPost = (path: string, body: unknown) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify(body) });

try {
  cookie = grab(await authPost("/api/auth/sign-up/email", { email, password: "TucTest-12345", name: "TUC" })); // gitleaks:allow (throwaway local test account)
  orgId = ((await (await authPost("/api/auth/organization/create", { name: `TUC ${stamp}`, slug: `tuc-${stamp}` })).json()) as any).id ?? "";
  cookie = grab(await authPost("/api/auth/organization/set-active", { organizationId: orgId }), cookie);
  const { rows: urows } = await pool.query('SELECT "id" FROM "user" WHERE "email"=$1', [email]);
  const userId = urows[0].id as string;
  check("B: session ready", !!orgId && !!userId);

  // Seed a conversation whose LAST message is a dangling assistant tool_use,
  // exactly like a write proposal that was never confirmed.
  const convId = crypto.randomUUID();
  const now = Date.now();
  await pool.query(
    `INSERT INTO agent_conversations (id, organization_id, user_id, title, created_at, updated_at, pending)
     VALUES ($1,$2,$3,$4,$5,$5,$6)`,
    [convId, orgId, userId, "seed", now, JSON.stringify({ readResults: [], actions: [
      { id: "toolu_seed_1", name: "save_supplier", input: { name: "X" }, cmid: crypto.randomUUID() },
      { id: "toolu_seed_2", name: "save_inventory_item", input: { sku: "A", name: "A" }, cmid: crypto.randomUUID() },
    ] })],
  );
  await pool.query(
    `INSERT INTO agent_messages (id, conversation_id, organization_id, role, content, created_at)
     VALUES ($1,$2,$3,'user',$4,$5), ($6,$2,$3,'assistant',$7,$8)`,
    [
      crypto.randomUUID(), convId, orgId, JSON.stringify([{ type: "text", text: "process this invoice" }]), now,
      crypto.randomUUID(), JSON.stringify([
        { type: "text", text: "I'll create these:" },
        { type: "tool_use", id: "toolu_seed_1", name: "save_supplier", input: { name: "X" } },
        { type: "tool_use", id: "toolu_seed_2", name: "save_inventory_item", input: { sku: "A", name: "A" } },
      ]), now + 1,
    ],
  );

  // Now the user types a NEW message instead of approving. Before the fix this
  // sent a dangling tool_use to Anthropic → 400. After the fix it must succeed.
  const res = await fetch(`${BASE}/api/bro/chat`, {
    method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN },
    body: JSON.stringify({ conversationId: convId, message: "Actually, just tell me how many suppliers we have. One sentence." }),
  });
  // drain SSE, capturing any error event
  let sawError = false;
  let errMsg = "";
  let stopped = "";
  let text = "";
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let sep;
    while ((sep = buf.indexOf("\n\n")) !== -1) {
      const rec = buf.slice(0, sep); buf = buf.slice(sep + 2);
      let ev = "message"; const data: string[] = [];
      for (const line of rec.split("\n")) { if (line.startsWith("event:")) ev = line.slice(6).trim(); else if (line.startsWith("data:")) data.push(line.slice(5).trim()); }
      if (!data.length) continue;
      const d = JSON.parse(data.join("\n"));
      if (ev === "error") { sawError = true; errMsg = d.message; }
      if (ev === "text") text += d.delta ?? "";
      if (ev === "done") stopped = d.stopped;
    }
  }
  check("B: new message after dangling proposal did NOT error", !sawError, errMsg);
  check("B: turn completed normally", stopped === "end" || stopped === "end_turn" || text.length > 0, `stopped=${stopped}`);
  check("B: no 'tool_use ids' 400 leaked", !/tool_use.*tool_result/i.test(errMsg), errMsg);
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  if (orgId) {
    for (const t of ["agent_messages", "agent_conversations", "agent_usage", "inventory_suppliers", "activity_log", "mutation_receipts"]) {
      await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [orgId]).catch(() => {});
    }
    await pool.query('DELETE FROM "member" WHERE "organizationId"=$1', [orgId]).catch(() => {});
    await pool.query('DELETE FROM "organization" WHERE "id"=$1', [orgId]).catch(() => {});
  }
  const { rows } = await pool.query('SELECT "id" FROM "user" WHERE "email"=$1', [email]).catch(() => ({ rows: [] as any[] }));
  if (rows[0]?.id) {
    for (const t of ["session", "account", "user"]) await pool.query(`DELETE FROM "${t}" WHERE ${t === "user" ? "id" : '"userId"'}=$1`, [rows[0].id]).catch(() => {});
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
