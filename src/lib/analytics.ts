// Pure aggregation helpers. Everything is in INR (foreign amounts are converted at ingest).
export type Tx = {
  id: string; merchant: string; amount: number | string; currency: string; kind: string; category: string;
  occurred_at: string; status: string; confidence: number | string; description?: string | null; account_label?: string | null; source?: string | null;
};

const IST_MS = 5.5 * 3600e3;
export const istDay = (d: Date | string) => new Date(new Date(d).getTime() + IST_MS).toISOString().slice(0, 10);
const OUT = new Set(["debit", "fee"]);
const IN = new Set(["credit", "refund"]);
export const isOut = (t: Tx) => OUT.has(t.kind);
export const isIn = (t: Tx) => IN.has(t.kind);
export const isLive = (t: Tx) => t.status !== "ignored" && t.status !== "duplicate";
/** "RBL Bank ·4321" -> "RBL Bank". Rows without a label (older data, manual imports) fall under "Other". */
export const bankOf = (t: Pick<Tx, "account_label">) => (t.account_label ? t.account_label.split(" ·")[0].trim() : "") || "Other";
const num = (t: Tx) => Number(t.amount);
const monthKey = (day: string) => day.slice(0, 7);

export type BankStat = {
  bank: string; spent: number; received: number; count: number; spendCount: number; share: number; avg: number; topCategory?: string;
  cards: Array<{ label: string; spent: number; count: number }>; categories: Array<{ name: string; value: number }>;
};
export type Summary = {
  spend: number; income: number; net: number; count: number; spendCount: number; pendingCount: number; untagged: number;
  months: Array<{ month: string; spend: number; income: number }>;
  categories: Array<{ name: string; value: number }>;
  merchants: Array<{ name: string; value: number; count: number }>;
  banks: BankStat[];
  recurring: Array<{ merchant: string; amount: number; months: number; category: string }>;
  largest?: { merchant: string; amount: number; day: string };
};

function lastMonths(n: number, now: Date) {
  const out: string[] = []; const base = new Date(now.getTime() + IST_MS);
  for (let i = n - 1; i >= 0; i--) { const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1)); out.push(d.toISOString().slice(0, 7)); }
  return out;
}

export function summarise(all: Tx[], now = new Date()): Summary {
  const rows = all.filter(isLive);
  const outRows = rows.filter(isOut);
  const inRows = rows.filter(isIn);
  const spend = outRows.reduce((s, t) => s + num(t), 0);
  const income = inRows.reduce((s, t) => s + num(t), 0);

  // Month axis follows the data (latest 12 months), or the last 6 when empty.
  const days = rows.map((t) => istDay(t.occurred_at)).sort();
  let keys = lastMonths(6, now);
  if (days.length) {
    let y = Number(days[0].slice(0, 4)), m = Number(days[0].slice(5, 7));
    const last = monthKey(days[days.length - 1]); keys = [];
    while (keys.length < 600) {
      const k = `${y}-${String(m).padStart(2, "0")}`;
      keys.push(k); if (k >= last) break;
      if (++m > 12) { m = 1; y++; }
    }
    keys = keys.slice(-12);
  }
  const months = keys.map((month) => ({ month, spend: 0, income: 0 }));
  const byMonth = new Map(months.map((m) => [m.month, m]));
  for (const t of rows) { const m = byMonth.get(monthKey(istDay(t.occurred_at))); if (m) { if (isOut(t)) m.spend += num(t); else if (isIn(t)) m.income += num(t); } }

  const cat = new Map<string, number>(); const mer = new Map<string, { value: number; count: number }>();
  for (const t of outRows) {
    cat.set(t.category, (cat.get(t.category) ?? 0) + num(t));
    const c = mer.get(t.merchant) ?? { value: 0, count: 0 }; mer.set(t.merchant, { value: c.value + num(t), count: c.count + 1 });
  }

  const bankMap = new Map<string, BankStat & { catMap: Map<string, number>; cardMap: Map<string, { spent: number; count: number }> }>();
  for (const t of rows.filter((t) => isOut(t) || isIn(t))) {
    const b = bankOf(t);
    const s = bankMap.get(b) ?? { bank: b, spent: 0, received: 0, count: 0, spendCount: 0, share: 0, avg: 0, cards: [], categories: [], catMap: new Map(), cardMap: new Map() };
    s.count++;
    if (isOut(t)) {
      s.spent += num(t); s.spendCount++; s.catMap.set(t.category, (s.catMap.get(t.category) ?? 0) + num(t));
      const label = t.account_label ?? b; const c = s.cardMap.get(label) ?? { spent: 0, count: 0 }; s.cardMap.set(label, { spent: c.spent + num(t), count: c.count + 1 });
    } else s.received += num(t);
    bankMap.set(b, s);
  }
  const banks: BankStat[] = [...bankMap.values()].map(({ catMap, cardMap, ...s }) => {
    const categories = [...catMap].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    return { ...s, share: spend ? s.spent / spend : 0, avg: s.spendCount ? s.spent / s.spendCount : 0, topCategory: categories[0]?.name, categories,
      cards: [...cardMap].map(([label, v]) => ({ label, ...v })).sort((a, b) => b.spent - a.spent) };
  }).sort((a, b) => b.spent - a.spent || b.count - a.count);

  // Recurring: same merchant in >=2 distinct months at a consistent (±15%) amount.
  const per = new Map<string, Tx[]>();
  for (const t of outRows) if (t.merchant !== "Unidentified merchant") per.set(t.merchant, [...(per.get(t.merchant) ?? []), t]);
  const recurring: Summary["recurring"] = [];
  for (const [merchant, list] of per) {
    const distinct = new Set(list.map((t) => monthKey(istDay(t.occurred_at))));
    if (distinct.size < 2) continue;
    const a = list.map(num); const avg = a.reduce((x, y) => x + y, 0) / a.length;
    if (a.every((v) => Math.abs(v - avg) <= avg * 0.15)) recurring.push({ merchant, amount: avg, months: distinct.size, category: list[0].category });
  }
  recurring.sort((a, b) => b.amount - a.amount);

  const big = [...outRows].sort((a, b) => num(b) - num(a))[0];
  return {
    spend, income, net: income - spend, count: rows.length, spendCount: outRows.length,
    pendingCount: rows.filter((t) => t.status === "pending_review").length,
    untagged: outRows.filter((t) => t.category === "Uncategorized").length,
    months, banks, recurring: recurring.slice(0, 6),
    categories: [...cat].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 10),
    merchants: [...mer].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.value - a.value).slice(0, 8),
    largest: big ? { merchant: big.merchant, amount: num(big), day: istDay(big.occurred_at) } : undefined,
  };
}

/** Spend per IST day (for the calendar heatmap). */
export function dailySpend(all: Tx[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of all.filter(isLive).filter(isOut)) { const d = istDay(t.occurred_at); out[d] = (out[d] ?? 0) + num(t); }
  return out;
}

/** Unpaid card statements (due date today or later), earliest first. Uses all rows, never the filtered set. */
export function upcomingDues(all: Tx[], today = istDay(new Date())) {
  return all.filter((t) => t.category === "Statement" && t.description && isLive(t))
    .map((t) => ({ merchant: t.merchant.replace(/ statement$/i, ""), amount: num(t), due: t.description!.match(/Due (\d{4}-\d{2}-\d{2})/)?.[1] ?? "", label: t.account_label ?? "" }))
    .filter((d) => d.due && d.due >= today).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;
export function formatMoney(n: number, _currency = "INR", compact = false) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: compact ? 1 : 0, ...(compact ? { notation: "compact" } : {}) }).format(n);
}

/** Plain-language observations derived from the numbers (no AI needed). */
export function insights(s: Summary): string[] {
  const out: string[] = [];
  const bySpend = s.banks.filter((b) => b.spent > 0);
  if (bySpend.length) {
    const top = bySpend[0]; const busiest = [...s.banks].sort((a, b) => b.count - a.count)[0];
    out.push(`${top.bank} accounts for ${pct(top.share)} of your spending (${formatMoney(top.spent)}).`);
    if (busiest.bank !== top.bank) out.push(`${busiest.bank} is your most-used bank by number of transactions (${busiest.count}).`);
    if (top.topCategory && top.categories[0]) out.push(`On ${top.bank}, ${pct(top.categories[0].value / top.spent)} goes to ${top.topCategory}.`);
  }
  if (s.categories[0] && s.spend) out.push(`${s.categories[0].name} is your biggest category at ${pct(s.categories[0].value / s.spend)} of spend.`);
  if (s.largest) out.push(`Largest payment: ${formatMoney(s.largest.amount)} at ${s.largest.merchant} on ${s.largest.day}.`);
  const ms = s.months.filter((m) => m.spend > 0);
  if (ms.length >= 2) { const a = ms[ms.length - 2].spend, b = ms[ms.length - 1].spend; if (a > 0) out.push(`Spending in the latest month is ${b >= a ? "up" : "down"} ${Math.abs(Math.round(((b - a) / a) * 100))}% vs the month before.`); }
  if (s.recurring.length) out.push(`${s.recurring.length} recurring charge${s.recurring.length > 1 ? "s" : ""} totalling about ${formatMoney(s.recurring.reduce((x, r) => x + r.amount, 0))} a month.`);
  if (s.untagged) out.push(`${s.untagged} payment${s.untagged > 1 ? "s are" : " is"} still untagged — use Smart tag in Settings or pick a category once per merchant.`);
  return out;
}
