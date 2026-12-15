import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret } from "@/lib/crypto";
import { loadSettings, tgSend } from "@/lib/notify";
import { anomalies, budgetStatus, calendar, type Budget } from "@/lib/smart";
import { formatMoney } from "@/lib/analytics";
import type { Tx } from "@/lib/analytics";

type Db = SupabaseClient;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** After each sync: tell Telegram about budget thresholds (80%/100%) and anomalies, each exactly once. */
export async function sendSmartAlerts(db: Db, now = new Date()): Promise<{ sent: number }> {
  const { data: users } = await db.from("user_settings").select("workspace_id").eq("instant_alerts", true).not("telegram_chat_id", "is", null);
  let sent = 0;
  for (const u of users ?? []) {
    try {
      const wsId = u.workspace_id as string;
      const s = await loadSettings(db, wsId);
      if (!s?.telegram_bot_token_enc || !s.telegram_chat_id) continue;
      const [{ data: txs }, { data: bs }, { data: done }] = await Promise.all([
        db.from("transactions").select("id,merchant,amount,currency,kind,category,occurred_at,status,confidence,description,account_label,source").eq("workspace_id", wsId).eq("currency", "INR").order("occurred_at", { ascending: false }).limit(5000),
        db.from("budgets").select("category,monthly_amount").eq("workspace_id", wsId),
        db.from("smart_alerts_sent").select("key").eq("workspace_id", wsId),
      ]);
      const seen = new Set((done ?? []).map((d) => d.key as string));
      const budgets: Budget[] = (bs ?? []).map((b) => ({ category: b.category as string, amount: Number(b.monthly_amount) }));
      const { month } = calendar(now);
      const rows = (txs ?? []) as Tx[];
      const lines: Array<{ key: string; text: string }> = [];
      for (const b of budgetStatus(rows, budgets, now)) {
        for (const [th, label] of [[1, "over"], [0.8, "at 80% of"]] as const) {
          if (b.pct >= th) {
            const key = `budget:${b.category}:${month}:${th === 1 ? 100 : 80}`;
            if (!seen.has(key)) lines.push({ key, text: `${th === 1 ? "🚨" : "⚠️"} <b>${esc(b.category)}</b> is ${label} budget: ${esc(formatMoney(b.spent))} of ${esc(formatMoney(b.budget))}` });
            break; // 100% supersedes 80%
          }
        }
      }
      for (const a of anomalies(rows, now, 3)) if (!seen.has(a.key)) lines.push({ key: a.key, text: `🔎 <b>${esc(a.title)}</b>\n${esc(a.detail)}` });
      if (!lines.length) continue;
      await tgSend(decryptSecret(s.telegram_bot_token_enc), s.telegram_chat_id, lines.slice(0, 8).map((l) => l.text).join("\n\n") + (lines.length > 8 ? `\n…and ${lines.length - 8} more in the app.` : ""));
      await db.from("smart_alerts_sent").upsert(lines.map((l) => ({ workspace_id: wsId, key: l.key })));
      sent += lines.length;
    } catch (e) { console.error("Smart alerts failed:", e instanceof Error ? e.message : e); }
  }
  return { sent };
}
