import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import { CATEGORIES, TAG_GUIDE } from "@/lib/categorize";
import { runQuery, type QueryParams } from "@/lib/query-tool";
import { bankOf, istDay, type Tx } from "@/lib/analytics";

type Db = SupabaseClient;
export const MODELS = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — best answers" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest, cheapest" },
];
export const DEFAULT_MODEL = MODELS[0].id;
const API = "https://api.anthropic.com";
const headers = (key: string) => ({ "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" });

/** Anthropic Messages API call. Throws an Error whose message is safe to show the user. */
export async function claude(key: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`${API}/v1/messages`, { method: "POST", headers: headers(key), body: JSON.stringify(body), cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `HTTP ${res.status}`;
    if (res.status === 401) throw new Error("Anthropic rejected the API key. Check it in Settings.");
    if (res.status === 429) throw new Error("Anthropic rate limit or usage cap reached. Try again shortly.");
    if (res.status === 402 || /credit|billing/i.test(msg)) throw new Error("Your Anthropic account has no credit left: " + msg);
    throw new Error("Claude API error: " + msg.slice(0, 300));
  }
  return json;
}

export async function validateKey(key: string): Promise<void> {
  const res = await fetch(`${API}/v1/models?limit=1`, { headers: headers(key), cache: "no-store" });
  if (res.status === 401 || res.status === 403) throw new Error("That API key was rejected by Anthropic.");
  if (!res.ok) throw new Error(`Could not verify the key (HTTP ${res.status}).`);
}

export async function loadAi(db: Db, workspaceId: string): Promise<{ key: string; model: string } | null> {
  const { data, error } = await db.from("user_settings").select("anthropic_key_enc,ai_model").eq("workspace_id", workspaceId).maybeSingle();
  if (error || !data?.anthropic_key_enc) return null;
  try { return { key: decryptSecret(data.anthropic_key_enc), model: data.ai_model || DEFAULT_MODEL }; } catch { return null; }
}

const textOf = (resp: any): string => (resp.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim();
const jsonIn = (s: string) => { const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/); if (!m) throw new Error("Claude returned an unexpected format."); return JSON.parse(m[0]); };

/** Ask Claude to tag merchants the keyword engine could not place; saves confident answers as rules. */
export async function smartTag(db: Db, workspaceId: string, ai: { key: string; model: string }, limit = 40): Promise<{ merchants: number; tagged: number }> {
  const { data } = await db.from("transactions").select("merchant,description,kind").eq("workspace_id", workspaceId).eq("category", "Uncategorized").in("kind", ["debit", "fee", "credit"]).limit(600);
  const seen = new Map<string, string>();
  for (const r of data ?? []) if (!seen.has(r.merchant) && r.merchant !== "Unidentified merchant") seen.set(r.merchant, (r.description ?? "").match(/[\w.\-]{2,}@[a-z]{2,}/i)?.[0] ?? "");
  const list = [...seen].slice(0, limit);
  if (!list.length) return { merchants: 0, tagged: 0 };
  const allowed = CATEGORIES.filter((c) => !["Statement", "Credit card payment", "Uncategorized"].includes(c));
  const resp = await claude(ai.key, {
    model: ai.model, max_tokens: 6000,
    system: `You categorise Indian bank, UPI and credit-card transactions by payee name. Reply with ONLY JSON: {"results":[{"merchant":"<exact input>","category":"<one allowed category>","confidence":0.0-1.0}]}. Allowed categories: ${allowed.join(", ")}. A payee that looks like an individual person's name paid via UPI is "Personal transfer". If you genuinely cannot tell, use confidence below 0.5. ${TAG_GUIDE}`,
    messages: [{ role: "user", content: JSON.stringify(list.map(([merchant, vpa]) => ({ merchant, vpa }))) }],
  });
  type Res = { merchant: string; category: string; confidence: number };
  const results: Res[] = (() => {
    const txt = textOf(resp);
    try { return jsonIn(txt).results ?? []; }
    catch { // truncated/invalid JSON: keep every complete {"merchant":...} object instead of failing the whole batch
      return [...txt.matchAll(/\{[^{}]*"merchant"[^{}]*\}/g)].map((m) => { try { return JSON.parse(m[0]) as Res; } catch { return null; } }).filter((x): x is Res => !!x);
    }
  })();
  let tagged = 0;
  for (const r of results) {
    if (!seen.has(r.merchant) || !(allowed as readonly string[]).includes(r.category) || !(r.confidence >= 0.7)) continue;
    const match = r.merchant.trim().toLowerCase();
    const { data: ex } = await db.from("category_rules").select("id").eq("workspace_id", workspaceId).eq("match_text", match).maybeSingle();
    if (!ex) await db.from("category_rules").insert({ workspace_id: workspaceId, match_text: match, category: r.category });
    await db.from("transactions").update({ category: r.category }).eq("workspace_id", workspaceId).eq("merchant", r.merchant).eq("category", "Uncategorized");
    tagged++;
  }
  return { merchants: list.length, tagged };
}

const TOOL = {
  name: "query_transactions",
  description: "Query the user's transactions (all amounts in INR). Credit-card bill payments and statements are excluded. Use this for every number you state. Dates are YYYY-MM-DD (IST).",
  input_schema: {
    type: "object",
    properties: {
      from: { type: "string", description: "Start date inclusive, YYYY-MM-DD" }, to: { type: "string", description: "End date inclusive, YYYY-MM-DD" },
      direction: { type: "string", enum: ["out", "in", "all"], description: "out = money spent, in = money received (default out)" },
      bank: { type: "string", description: "Bank name, e.g. 'RBL Bank' (partial match)" }, category: { type: "string", description: "Exact category/tag name" },
      merchant: { type: "string", description: "Merchant name contains" }, min_amount: { type: "number" }, max_amount: { type: "number" },
      group_by: { type: "string", enum: ["none", "category", "bank", "merchant", "month", "day"] }, limit: { type: "integer", description: "Max rows/groups, default 15, max 50" },
    },
  },
};

export async function askAgent(ai: { key: string; model: string }, rows: Tx[], question: string, history: Array<{ role: "user" | "assistant"; content: string }>) {
  const banks = [...new Set(rows.map(bankOf))].slice(0, 12);
  const system = `You are the analyst inside VaultMail, a personal finance tracker built from the user's bank, UPI and credit-card emails. Today is ${istDay(new Date())} (IST). All money is INR (₹, Indian digit grouping). Banks present: ${banks.join(", ") || "none yet"}. Categories: ${CATEGORIES.join(", ")}. ` +
    `Always call query_transactions to get figures — never guess or estimate numbers. Run several queries when needed (e.g. one for outflow, one for inflow). If the data is empty or doesn't cover the question, say so plainly. Answer concisely with the key numbers first, then a short breakdown. Do not mention tool names.`;
  const messages: any[] = [...history.slice(-8), { role: "user", content: question }];
  let looked = 0;
  for (let i = 0; i < 6; i++) {
    const resp = await claude(ai.key, { model: ai.model, max_tokens: 1500, system, tools: [TOOL], messages });
    const uses = (resp.content ?? []).filter((b: any) => b.type === "tool_use");
    if (resp.stop_reason !== "tool_use" || !uses.length) return { answer: textOf(resp) || "I couldn't produce an answer.", queries: looked };
    messages.push({ role: "assistant", content: resp.content });
    messages.push({ role: "user", content: uses.map((u: any) => { looked++; return { type: "tool_result", tool_use_id: u.id, content: JSON.stringify(runQuery(rows, u.input as QueryParams)) }; }) });
  }
  return { answer: "That question needed too many lookups — try asking it more narrowly.", queries: looked };
}

const EXTRACT_SYSTEM = "Extract every transaction line from this bank or credit-card statement. Output ONLY lines in the form: YYYY-MM-DD|description|amount|DR or CR|currency (ISO code, default INR). Amount is a plain number without separators. Skip opening/closing balances, totals, headers and summaries. Output nothing else.";
type Extracted = { rows: Array<{ date: string; description: string; amount: number; kind: "debit" | "credit"; currency: string }>; truncated: boolean };
function parseLines(resp: any): Extracted {
  const rows = textOf(resp).split("\n").map((l) => l.trim().split("|")).filter((p) => p.length >= 4 && /^\d{4}-\d{2}-\d{2}$/.test(p[0]))
    .map((p) => ({ date: p[0], description: p[1].trim(), amount: Math.abs(Number(p[2].replace(/[^\d.]/g, ""))), kind: /cr/i.test(p[3]) ? "credit" as const : "debit" as const, currency: (p[4] || "INR").trim().toUpperCase().slice(0, 3) }))
    .filter((r) => r.amount > 0);
  return { rows, truncated: resp.stop_reason === "max_tokens" };
}

/** Read an (unlocked) statement PDF directly with Claude. */
export async function extractFromPdf(ai: { key: string; model: string }, pdfBase64: string): Promise<Extracted> {
  return parseLines(await claude(ai.key, { model: ai.model, max_tokens: 8000, system: EXTRACT_SYSTEM,
    messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdfBase64 } }, { type: "text", text: "Extract the transactions." }] }] }));
}

/** Extract from statement text we already decrypted locally (used when the PDF is password-protected). */
export async function extractFromText(ai: { key: string; model: string }, text: string): Promise<Extracted> {
  return parseLines(await claude(ai.key, { model: ai.model, max_tokens: 8000, system: EXTRACT_SYSTEM, messages: [{ role: "user", content: text.slice(0, 60_000) }] }));
}
