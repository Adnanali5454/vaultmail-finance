import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import { formatMoney } from "@/lib/analytics";

type Db = SupabaseClient;
export type NewTx = { merchant: string; amount: number; currency: string; kind: string; category: string; occurred_at: string; account_label: string | null };
export type Settings = {
  workspace_id: string; telegram_bot_token_enc: string | null; telegram_chat_id: string | null;
  daily_summary: boolean; summary_hour: number; instant_alerts: boolean; last_summary_on: string | null;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const IST_MS = 5.5 * 3600e3;
export const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
export const istHour = (d: Date) => new Date(d.getTime() + IST_MS).getUTCHours();

export async function tgCall(token: string, method: string, body?: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}), cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(json.description || `Telegram HTTP ${res.status}`);
  return json.result;
}
export const tgSend = (token: string, chatId: string, html: string) =>
  tgCall(token, "sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true });

export async function loadSettings(db: Db, workspaceId: string): Promise<Settings | null> {
  const { data, error } = await db.from("user_settings").select("*").eq("workspace_id", workspaceId).maybeSingle();
  if (error) return null; // table may not exist yet
  return (data as Settings) ?? null;
}

const ready = (s: Settings | null): s is Settings & { telegram_bot_token_enc: string; telegram_chat_id: string } => !!s?.telegram_bot_token_enc && !!s.telegram_chat_id;

function line(t: NewTx): string {
  const amt = `<b>${esc(formatMoney(t.amount, t.currency))}</b>`;
  const acct = t.account_label ? ` · ${esc(t.account_label)}` : "";
  const day = new Date(t.occurred_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });
  switch (t.kind) {
    case "credit": return `💰 ${amt} received from <b>${esc(t.merchant)}</b>\n${esc(t.category)}${acct} · ${day}`;
    case "refund": return `↩️ ${amt} refund from <b>${esc(t.merchant)}</b>${acct} · ${day}`;
    case "transfer": return `🔁 ${amt} ${esc(t.merchant)} (bill payment, not counted)${acct} · ${day}`;
    default: return `💸 ${amt} at <b>${esc(t.merchant)}</b>\n${esc(t.category)}${acct} · ${day}`;
  }
}

export async function notifyNewTransactions(db: Db, workspaceId: string, txs: NewTx[]) {
  if (!txs.length) return;
  const s = await loadSettings(db, workspaceId);
  if (!ready(s) || !s.instant_alerts) return;
  const token = decryptSecret(s.telegram_bot_token_enc);
  if (txs.length > 6) {
    const spend = txs.filter((t) => t.kind === "debit" || t.kind === "fee").reduce((a, t) => a + t.amount, 0);
    await tgSend(token, s.telegram_chat_id, `🔔 <b>${txs.length} new transactions</b> detected${spend ? ` · ${esc(formatMoney(spend, txs[0].currency))} spent` : ""}. Open the dashboard for details.`);
    return;
  }
  for (const t of txs) await tgSend(token, s.telegram_chat_id, line(t));
}

type Row = { merchant: string; amount: number | string; kind: string; category: string; occurred_at: string; status: string; description: string | null; currency: string };

export function buildSummary(rows: Row[], now = new Date()): string {
  const live = rows.filter((r) => r.status !== "ignored" && r.status !== "duplicate" && r.currency === "INR");
  const today = istDay(now);
  const month = today.slice(0, 7);
  const prev = istDay(new Date(now.getTime() - 32 * 864e5)).slice(0, 7);
  const spend = (r: Row) => r.kind === "debit" || r.kind === "fee";
  const inflow = (r: Row) => r.kind === "credit" || r.kind === "refund";
  const sum = (a: Row[]) => a.reduce((s, r) => s + Number(r.amount), 0);
  const day = (r: Row) => istDay(new Date(r.occurred_at));
  const m = (n: number) => esc(formatMoney(n, "INR"));

  const todayRows = live.filter((r) => day(r) === today && spend(r));
  const monthRows = live.filter((r) => day(r).startsWith(month) && spend(r));
  const dayOfMonth = Number(today.slice(8));
  const prevSame = live.filter((r) => day(r).startsWith(prev) && Number(day(r).slice(8)) <= dayOfMonth && spend(r));
  const income = sum(live.filter((r) => day(r).startsWith(month) && inflow(r)));

  const cats = new Map<string, number>();
  for (const r of monthRows) cats.set(r.category, (cats.get(r.category) ?? 0) + Number(r.amount));
  const top = [...cats].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const untagged = monthRows.filter((r) => r.category === "Uncategorized").length;

  const dues = live.filter((r) => r.category === "Statement" && r.description).map((r) => {
    const d = r.description!.match(/Due (\d{4}-\d{2}-\d{2})/)?.[1];
    return d && d >= today ? { due: d, amount: Number(r.amount), merchant: r.merchant } : null;
  }).filter((x): x is { due: string; amount: number; merchant: string } => !!x).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 3);

  const out: string[] = [`📊 <b>Daily money summary</b> · ${new Date(now).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" })}`, ""];
  out.push(todayRows.length ? `<b>Today:</b> ${m(sum(todayRows))} across ${todayRows.length} payment${todayRows.length > 1 ? "s" : ""}` : "<b>Today:</b> no spending recorded");
  for (const r of todayRows.slice(0, 5)) out.push(`  • ${esc(r.merchant)} — ${m(Number(r.amount))}`);
  out.push("", `<b>This month:</b> ${m(sum(monthRows))} spent · ${m(income)} received`);
  if (prevSame.length) { const p = sum(prevSame), c = sum(monthRows); out.push(`  ${c > p ? "▲" : "▼"} ${Math.abs(Math.round(((c - p) / p) * 100))}% vs same days last month`); }
  if (top.length) { out.push("", "<b>Top categories</b>"); for (const [c, v] of top) out.push(`  • ${esc(c)} — ${m(v)}`); }
  if (dues.length) { out.push("", "<b>Upcoming card dues</b>"); for (const d of dues) out.push(`  • ${esc(d.merchant)} ${m(d.amount)} — due ${d.due}`); }
  if (untagged) out.push("", `🏷 ${untagged} transaction${untagged > 1 ? "s" : ""} still need a category.`);
  return out.join("\n");
}

export async function sendSummaryNow(db: Db, s: Settings & { telegram_bot_token_enc: string; telegram_chat_id: string }, now = new Date()) {
  const since = new Date(now.getTime() - 70 * 864e5).toISOString();
  const { data } = await db.from("transactions").select("merchant,amount,kind,category,occurred_at,status,description,currency").eq("workspace_id", s.workspace_id).gte("occurred_at", since).limit(3000);
  await tgSend(decryptSecret(s.telegram_bot_token_enc), s.telegram_chat_id, buildSummary((data ?? []) as Row[], now));
}

/** Called by the 15-minute cron: sends each workspace's daily summary once, at/after its chosen IST hour. */
export async function sendDueSummaries(db: Db, now = new Date()) {
  const { data, error } = await db.from("user_settings").select("*").eq("daily_summary", true).not("telegram_chat_id", "is", null);
  if (error || !data) return { sent: 0 };
  let sent = 0;
  for (const s of data as Settings[]) {
    if (!ready(s) || istDay(now) === s.last_summary_on || istHour(now) < s.summary_hour) continue;
    try {
      await sendSummaryNow(db, s, now);
      await db.from("user_settings").update({ last_summary_on: istDay(now) }).eq("workspace_id", s.workspace_id);
      sent++;
    } catch (e) { console.error("Summary failed for workspace", s.workspace_id, e instanceof Error ? e.message : e); }
  }
  return { sent };
}
