// "Smart" layer: forecast, budgets, anomalies and subscriptions. Pure functions over Tx rows (INR), IST calendar.
import { istDay, isLive, isOut, type Tx } from "./analytics.ts";

const num = (t: Tx) => Number(t.amount);
const DAY = 86400e3;
const spendRows = (all: Tx[]) => all.filter(isLive).filter(isOut);
const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const norm = (m: string) => m.toLowerCase().replace(/\s+/g, " ").trim();
const dayMs = (d: string) => Date.parse(d + "T00:00:00Z");
const addDays = (d: string, n: number) => new Date(dayMs(d) + n * DAY).toISOString().slice(0, 10);

export function calendar(now: Date) {
  const today = istDay(now); const month = today.slice(0, 7);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return { today, month, dayOfMonth: Number(today.slice(8, 10)), daysInMonth: new Date(Date.UTC(y, m, 0)).getUTCDate() };
}
export const prevMonths = (month: string, n: number) => {
  const out: string[] = []; let y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  for (let i = 0; i < n; i++) { if (--m < 1) { m = 12; y--; } out.push(`${y}-${String(m).padStart(2, "0")}`); }
  return out;
};

/** Spend per category for one month (YYYY-MM). */
export function categorySpend(all: Tx[], month: string) {
  const out = new Map<string, number>();
  for (const t of spendRows(all)) if (istDay(t.occurred_at).startsWith(month)) out.set(t.category, (out.get(t.category) ?? 0) + num(t));
  return out;
}
const monthTotal = (all: Tx[], month: string) => [...categorySpend(all, month).values()].reduce((a, b) => a + b, 0);

/** Months before `month` that have any data, so a brand-new account doesn't drag the average to zero. */
function historyMonths(all: Tx[], month: string, n = 3) {
  const have = new Set(spendRows(all).map((t) => istDay(t.occurred_at).slice(0, 7)));
  return prevMonths(month, 12).filter((m) => have.has(m)).slice(0, n);
}

export type Forecast = {
  spent: number; projected: number; low: number; high: number; lastMonth: number; avgPrev: number;
  vsAvgPct: number | null; daysLeft: number; dailyRate: number; basis: "history" | "pace";
};
/** Month-end projection: blends this month's pace with the average daily spend of recent months (history weighs more early in the month). */
export function forecast(all: Tx[], now = new Date()): Forecast {
  const { month, dayOfMonth, daysInMonth } = calendar(now);
  const spent = monthTotal(all, month);
  const hist = historyMonths(all, month);
  const avgPrev = hist.length ? hist.reduce((s, m) => s + monthTotal(all, m), 0) / hist.length : 0;
  const lastMonth = monthTotal(all, prevMonths(month, 1)[0]);
  const pace = spent / dayOfMonth;
  const histRate = avgPrev / 30;
  const w = hist.length ? dayOfMonth / daysInMonth : 1; // weight on current pace
  const dailyRate = pace * w + histRate * (1 - w);
  const daysLeft = daysInMonth - dayOfMonth;
  const projected = spent + dailyRate * daysLeft;
  const spread = (daysLeft / daysInMonth) * 0.35; // uncertainty shrinks as the month ends
  return {
    spent, projected, low: spent + dailyRate * daysLeft * (1 - spread * 2), high: spent + dailyRate * daysLeft * (1 + spread * 2),
    lastMonth, avgPrev, vsAvgPct: avgPrev > 0 ? (projected - avgPrev) / avgPrev : null, daysLeft, dailyRate, basis: hist.length ? "history" : "pace",
  };
}

export type Budget = { category: string; amount: number };
export type BudgetStatus = { category: string; budget: number; spent: number; pct: number; projected: number; level: "ok" | "warn" | "projected-over" | "over" };
export function budgetStatus(all: Tx[], budgets: Budget[], now = new Date()): BudgetStatus[] {
  const { month, dayOfMonth, daysInMonth } = calendar(now);
  const spent = categorySpend(all, month);
  const hist = historyMonths(all, month);
  return budgets.map((b) => {
    const s = spent.get(b.category) ?? 0;
    const prior = hist.length ? hist.reduce((a, m) => a + (categorySpend(all, m).get(b.category) ?? 0), 0) / hist.length : 0;
    const w = hist.length ? dayOfMonth / daysInMonth : 1;
    const projected = s + ((s / dayOfMonth) * w + (prior / 30) * (1 - w)) * (daysInMonth - dayOfMonth);
    const pct = b.amount > 0 ? s / b.amount : 0;
    const level: BudgetStatus["level"] = pct >= 1 ? "over" : projected > b.amount * 1.05 && pct >= 0.4 ? "projected-over" : pct >= 0.8 ? "warn" : "ok";
    return { category: b.category, budget: b.amount, spent: s, pct, projected, level };
  }).sort((a, b) => b.pct - a.pct);
}
/** Suggested monthly budgets: the 3-month average per category, rounded up to ₹500, for categories you actually spend on. */
export function suggestBudgets(all: Tx[], now = new Date()): Budget[] {
  const { month } = calendar(now); const hist = historyMonths(all, month);
  if (!hist.length) return [];
  const totals = new Map<string, number>();
  for (const m of hist) for (const [c, v] of categorySpend(all, m)) totals.set(c, (totals.get(c) ?? 0) + v);
  return [...totals].map(([category, v]) => ({ category, avg: v / hist.length }))
    .filter((b) => b.avg >= 300).map((b) => ({ category: b.category, amount: Math.ceil(b.avg / 500) * 500 }))
    .filter((b) => b.category !== "Statement" && b.category !== "Transfer").sort((a, b) => b.amount - a.amount).slice(0, 8);
}

export type Cadence = "weekly" | "monthly" | "yearly";
export type Subscription = {
  merchant: string; amount: number; cadence: Cadence; count: number; lastDate: string; nextDate: string; perYear: number; category: string;
  priceChange?: { from: number; to: number };
};
const CADENCE: Array<[Cadence, number, number, number]> = [["weekly", 6, 8, 7], ["monthly", 26, 35, 30], ["yearly", 350, 380, 365]];
/** Merchants charged on a steady rhythm for a steady amount. Skips ones that stopped (no charge for 1.6x the cadence). */
export function subscriptions(all: Tx[], now = new Date()): Subscription[] {
  const today = istDay(now); const by = new Map<string, Tx[]>();
  for (const t of spendRows(all)) { const k = norm(t.merchant); if (k) by.set(k, [...(by.get(k) ?? []), t]); }
  const out: Subscription[] = [];
  for (const rows of by.values()) {
    const sorted = rows.map((t) => ({ t, d: istDay(t.occurred_at), a: num(t) })).sort((x, y) => x.d.localeCompare(y.d));
    // One charge per day (an app retrying a payment shouldn't look like two cycles).
    const uniq = sorted.filter((x, i) => i === 0 || x.d !== sorted[i - 1].d);
    const gaps = uniq.slice(1).map((x, i) => (dayMs(x.d) - dayMs(uniq[i].d)) / DAY);
    const mg = median(gaps);
    const rule = CADENCE.find(([, lo, hi]) => mg >= lo && mg <= hi);
    const minCount = rule?.[0] === "yearly" ? 2 : 3;
    if (!rule || uniq.length < minCount) continue;
    const typical = median(uniq.map((x) => x.a));
    const steady = uniq.filter((x) => Math.abs(x.a - typical) <= typical * 0.12).length / uniq.length;
    const regular = gaps.filter((g) => g >= rule[1] - 3 && g <= rule[2] + 3).length / gaps.length;
    if (steady < 0.6 || regular < 0.7 || typical < 20) continue;
    const last = uniq[uniq.length - 1]; const [cad, , , days] = rule;
    if ((dayMs(today) - dayMs(last.d)) / DAY > days * 1.6) continue;
    const prev = median(uniq.slice(0, -1).slice(-3).map((x) => x.a));
    const changed = prev > 0 && Math.abs(last.a - prev) > prev * 0.05 && Math.abs(last.a - prev) >= 10;
    out.push({
      merchant: last.t.merchant, amount: last.a, cadence: cad, count: uniq.length, lastDate: last.d, nextDate: addDays(last.d, days),
      perYear: last.a * (365 / days), category: last.t.category, ...(changed ? { priceChange: { from: prev, to: last.a } } : {}),
    });
  }
  return out.sort((a, b) => b.perYear - a.perYear);
}

export type Anomaly = { key: string; type: "large" | "duplicate" | "price-change"; severity: "high" | "medium"; title: string; detail: string; txId?: string; day: string };
/** Things worth a second look in the last `windowDays` days. Each has a stable key so alerts are sent only once. */
export function anomalies(all: Tx[], now = new Date(), windowDays = 7): Anomaly[] {
  const rows = spendRows(all).map((t) => ({ t, d: istDay(t.occurred_at), a: num(t), k: norm(t.merchant) })).sort((x, y) => x.t.occurred_at.localeCompare(y.t.occurred_at));
  const since = addDays(istDay(now), -windowDays);
  const overall = rows.map((r) => r.a).sort((a, b) => a - b);
  const p95 = overall.length >= 20 ? overall[Math.floor(overall.length * 0.95)] : Infinity;
  const out: Anomaly[] = [];
  rows.forEach((r, i) => {
    if (r.d < since) return;
    const before = rows.slice(0, i).filter((x) => x.k === r.k);
    const med = median(before.map((x) => x.a));
    const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
    if (before.length >= 3 && r.a > med * 3 && r.a - med >= 1000)
      out.push({ key: `large:${r.t.id}`, type: "large", severity: "high", day: r.d, txId: r.t.id, title: `Unusually large: ${r.t.merchant}`, detail: `${inr(r.a)} — you usually pay about ${inr(med)} here.` });
    else if (before.length < 3 && r.a >= Math.max(p95, 5000) && !["Transfer", "Statement"].includes(r.t.category))
      out.push({ key: `large:${r.t.id}`, type: "large", severity: "medium", day: r.d, txId: r.t.id, title: `Large one-off: ${r.t.merchant}`, detail: `${inr(r.a)} to a merchant you rarely use (top 5% of your payments).` });
    const twin = rows.slice(0, i).reverse().find((x) => x.k === r.k && x.a === r.a && (dayMs(r.d) - dayMs(x.d)) / DAY <= 2);
    if (twin && r.a >= 500)
      out.push({ key: `dup:${r.t.id}`, type: "duplicate", severity: "high", day: r.d, txId: r.t.id, title: `Possible double charge: ${r.t.merchant}`, detail: `${inr(r.a)} charged twice within 2 days (${twin.d} and ${r.d}).` });
  });
  for (const s of subscriptions(all, now))
    if (s.priceChange && s.lastDate >= since)
      out.push({ key: `price:${norm(s.merchant)}:${s.lastDate}`, type: "price-change", severity: "medium", day: s.lastDate, title: `Price change: ${s.merchant}`, detail: `Now ${`₹${Math.round(s.priceChange.to).toLocaleString("en-IN")}`} (was ${`₹${Math.round(s.priceChange.from).toLocaleString("en-IN")}`}).` });
  return out.sort((a, b) => b.day.localeCompare(a.day));
}
