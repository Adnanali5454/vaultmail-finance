import { bankOf, istDay, isIn, isLive, isOut, type Tx } from "./analytics.ts";

export type QueryParams = {
  from?: string; to?: string; direction?: "out" | "in" | "all"; bank?: string; category?: string; merchant?: string;
  min_amount?: number; max_amount?: number; group_by?: "none" | "category" | "bank" | "merchant" | "month" | "day"; limit?: number;
};

/** Deterministic query over the user's transactions; the AI calls this so every number it quotes is computed, not guessed. */
export function runQuery(all: Tx[], p: QueryParams) {
  const dir = p.direction ?? "out";
  const m = p.merchant?.toLowerCase(); const bank = p.bank?.toLowerCase(); const cat = p.category?.toLowerCase();
  const rows = all.filter(isLive).filter((t) => {
    // Credit-card bill payments and statements are neither money out nor in.
    if (!(isOut(t) || isIn(t))) return false;
    if (dir === "out" && !isOut(t)) return false;
    if (dir === "in" && !isIn(t)) return false;
    const day = istDay(t.occurred_at);
    if (p.from && day < p.from) return false;
    if (p.to && day > p.to) return false;
    if (bank && !bankOf(t).toLowerCase().includes(bank)) return false;
    if (cat && t.category.toLowerCase() !== cat) return false;
    if (m && !t.merchant.toLowerCase().includes(m)) return false;
    const a = Number(t.amount);
    if (p.min_amount !== undefined && a < p.min_amount) return false;
    if (p.max_amount !== undefined && a > p.max_amount) return false;
    return true;
  });
  const total = (xs: Tx[]) => Math.round(xs.reduce((s, t) => s + Number(t.amount), 0) * 100) / 100;
  const out: Record<string, unknown> = { currency: "INR", count: rows.length, total_inr: total(rows), outflow_inr: total(rows.filter(isOut)), inflow_inr: total(rows.filter(isIn)) };
  const limit = Math.min(Math.max(p.limit ?? 15, 1), 50);
  const g = p.group_by ?? "none";
  if (g === "none") {
    out.transactions = [...rows].sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)).slice(0, limit)
      .map((t) => ({ date: istDay(t.occurred_at), merchant: t.merchant, category: t.category, bank: bankOf(t), direction: isOut(t) ? "out" : "in", amount_inr: Number(t.amount) }));
  } else {
    const key = (t: Tx) => g === "category" ? t.category : g === "bank" ? bankOf(t) : g === "merchant" ? t.merchant : g === "month" ? istDay(t.occurred_at).slice(0, 7) : istDay(t.occurred_at);
    const map = new Map<string, Tx[]>(); for (const t of rows) map.set(key(t), [...(map.get(key(t)) ?? []), t]);
    out.groups = [...map].map(([k, xs]) => ({ key: k, count: xs.length, total_inr: total(xs), outflow_inr: total(xs.filter(isOut)), inflow_inr: total(xs.filter(isIn)) }))
      .sort((a, b) => (g === "month" || g === "day" ? a.key.localeCompare(b.key) : b.total_inr - a.total_inr)).slice(0, limit);
  }
  return out;
}
