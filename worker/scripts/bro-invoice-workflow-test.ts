// Full invoice workflow through the REAL B.R.O. HTTP stack (upload → chat →
// approve writes) with a real scanned invoice, then verifies the DB. Drives the
// exact endpoints the UI calls. Auto-approves every proposed write.
//   DATABASE_URL=... BASE=http://localhost:8787 IMG=/path/to/invoice.jpg \
//     TAX_ID=<the supplier tax ID printed on that invoice> \
//     bun scripts/bro-invoice-workflow-test.ts
import { Pool } from "@neondatabase/serverless";
import { readFileSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:8787";
const ORIGIN = process.env.ORIGIN ?? "https://app.lmkorvin.com";
const IMG = process.env.IMG!;
const TAX_ID = process.env.TAX_ID!;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const stamp = Date.now();
const email = `bro-wf-${stamp}@test.gr`;
const PASSWORD = "BroWF-123456"; // gitleaks:allow (throwaway local test account)

let failed = 0;
const check = (l: string, c: boolean, extra = "") => {
  console.log(`${c ? "ok  " : "FAIL"} ${l}${extra ? " — " + extra : ""}`);
  if (!c) failed += 1;
};
const grab = (res: Response, prev = "") => {
  const jar = new Map<string, string>(prev.split("; ").filter(Boolean).map((c) => [c.split("=")[0], c]));
  for (const sc of res.headers.getSetCookie?.() ?? []) {
    const pair = sc.split(";")[0];
    jar.set(pair.split("=")[0], pair);
  }
  return [...jar.values()].join("; ");
};
let cookie = "";
const authPost = (path: string, body: unknown) =>
  fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: ORIGIN }, body: JSON.stringify(body) });

interface SseOut {
  text: string;
  conversationId: string;
  confirm: Array<{ id: string; name: string; input: Record<string, unknown> }> | null;
  stopped: string;
  tools: string[];
}
const readStream = async (res: Response): Promise<SseOut> => {
  const out: SseOut = { text: "", conversationId: "", confirm: null, stopped: "", tools: [] };
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let sep;
    while ((sep = buf.indexOf("\n\n")) !== -1) {
      const rec = buf.slice(0, sep);
      buf = buf.slice(sep + 2);
      let ev = "message";
      const data: string[] = [];
      for (const line of rec.split("\n")) {
        if (line.startsWith("event:")) ev = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trim());
      }
      if (!data.length) continue;
      const d = JSON.parse(data.join("\n"));
      if (ev === "meta") out.conversationId = d.conversationId;
      if (ev === "text") out.text += d.delta ?? "";
      if (ev === "tool_start") out.tools.push(d.name);
      if (ev === "confirm") out.confirm = d.actions;
      if (ev === "done") out.stopped = d.stopped;
    }
  }
  return out;
};

let orgId = "";
try {
  // session
  cookie = grab(await authPost("/api/auth/sign-up/email", { email, password: PASSWORD, name: "WF" }));
  const org = await authPost("/api/auth/organization/create", { name: `WF ${stamp}`, slug: `wf-${stamp}` });
  orgId = ((await org.json()) as { id?: string }).id ?? "";
  cookie = grab(await authPost("/api/auth/organization/set-active", { organizationId: orgId }), cookie);
  check("session + org", !!orgId);

  // upload the invoice image
  const bytes = readFileSync(IMG);
  const up = await fetch(`${BASE}/api/bro/upload`, {
    method: "POST",
    headers: { "content-type": "image/jpeg", "x-file-name": "invoice.jpg", cookie, origin: ORIGIN },
    body: bytes,
  });
  const att = (await up.json()) as { key: string; name: string };
  check("uploaded invoice", up.ok && !!att.key);

  // one instruction that fully specifies intent (incl. selling price) so the
  // agent proceeds straight to proposing writes.
  const instruction =
    "This is a supplier invoice (photo). Create the supplier. For each line item, create an inventory item (invoice quantity as stock, unit price as cost) AND a sellable product/service priced at cost plus 30%. Finally record the whole bill as an expense marked paid. Go ahead and propose all the changes.";

  let res = await fetch(`${BASE}/api/bro/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: ORIGIN },
    body: JSON.stringify({ message: instruction, attachments: [{ key: att.key, name: att.name }] }),
  });
  let out = await readStream(res);
  const convId = out.conversationId;
  check("extraction turn produced output", out.text.length > 0 || out.confirm != null, out.stopped);

  // If it asked a question instead of proposing, nudge it once.
  if (!out.confirm && out.stopped !== "timeout") {
    res = await fetch(`${BASE}/api/bro/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: ORIGIN },
      body: JSON.stringify({ conversationId: convId, message: "Yes, proceed with all of that now — propose the changes." }),
    });
    out = await readStream(res);
  }

  // Approve every proposed write, looping across confirm rounds.
  let rounds = 0;
  let totalApproved = 0;
  while (out.confirm && out.confirm.length > 0 && rounds < 10) {
    rounds += 1;
    totalApproved += out.confirm.length;
    const decisions = Object.fromEntries(out.confirm.map((a) => [a.id, true]));
    const cres = await fetch(`${BASE}/api/bro/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, origin: ORIGIN },
      body: JSON.stringify({ conversationId: convId, decisions }),
    });
    out = await readStream(cres);
  }
  check("write proposals were made + approved", totalApproved > 0, `${totalApproved} actions over ${rounds} rounds`);
  check("workflow did not stall", out.stopped !== "timeout", out.stopped);

  // ── DB verification ───────────────────────────────────────────────────────
  const sup = await pool.query("SELECT public_id, company_name, tax_id FROM inventory_suppliers WHERE organization_id=$1 AND deleted_at IS NULL", [orgId]);
  check("supplier created", sup.rows.length === 1, JSON.stringify(sup.rows.map((r) => r.company_name)));
  check(`supplier ΑΦΜ ${TAX_ID}`, sup.rows.some((r) => String(r.tax_id) === TAX_ID), sup.rows[0]?.tax_id);

  const items = await pool.query("SELECT sku, current_stock, cost_price FROM inventory_items WHERE organization_id=$1 AND deleted_at IS NULL ORDER BY sku", [orgId]);
  check("7 inventory items created", items.rows.length === 7, `${items.rows.length}: ${items.rows.map((r) => r.sku).join(",")}`);
  const porobeton = items.rows.find((r) => String(r.sku).includes("80-896"));
  check("POROBETON stock = 6", porobeton && Number(porobeton.current_stock) === 6, porobeton?.current_stock);

  const products = await pool.query("SELECT count(*)::int n FROM products_services WHERE organization_id=$1 AND deleted_at IS NULL", [orgId]);
  check("7 sellable products created", Number(products.rows[0].n) === 7, products.rows[0].n);

  const bills = await pool.query("SELECT public_id, total_amount, payment_status FROM purchase_orders WHERE organization_id=$1 AND deleted_at IS NULL", [orgId]);
  check("1 expense bill created", bills.rows.length === 1, JSON.stringify(bills.rows));
  check("bill total ≈ 51.70", bills.rows[0] && Math.abs(Number(bills.rows[0].total_amount) - 51.7) < 0.5, bills.rows[0]?.total_amount);
  check("bill marked paid", bills.rows[0]?.payment_status === "paid", bills.rows[0]?.payment_status);

  const attribution = await pool.query("SELECT DISTINCT actor_name FROM activity_log WHERE organization_id=$1", [orgId]);
  check("actions attributed to (B.R.O.)", attribution.rows.some((r) => String(r.actor_name).includes("(B.R.O.)")), JSON.stringify(attribution.rows));
} catch (error) {
  console.error("ERROR", error);
  failed += 1;
} finally {
  if (orgId) {
    for (const t of ["agent_jobs", "agent_messages", "agent_conversations", "agent_usage", "activity_log", "inventory_stock_movements", "purchase_order_items", "purchase_orders", "products_services", "product_service_templates", "inventory_items", "inventory_suppliers", "mutation_receipts"]) {
      await pool.query(`DELETE FROM "${t}" WHERE organization_id=$1`, [orgId]).catch(() => {});
    }
    await pool.query('DELETE FROM "member" WHERE "organizationId"=$1', [orgId]).catch(() => {});
    await pool.query('DELETE FROM "organization" WHERE "id"=$1', [orgId]).catch(() => {});
  }
  const { rows } = await pool.query('SELECT "id" FROM "user" WHERE "email"=$1', [email]).catch(() => ({ rows: [] as any[] }));
  if (rows[0]?.id) {
    await pool.query('DELETE FROM "session" WHERE "userId"=$1', [rows[0].id]).catch(() => {});
    await pool.query('DELETE FROM "account" WHERE "userId"=$1', [rows[0].id]).catch(() => {});
    await pool.query('DELETE FROM "user" WHERE "id"=$1', [rows[0].id]).catch(() => {});
  }
  await pool.end();
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed ? 1 : 0);
