import { bankOf, istDay, isIn, isOut, type Tx } from "./analytics.ts";

export type Filters = { range: string; from?: string; to?: string; bank?: string; cat?: string; dir: "all" | "out" | "in"; q?: string };
export const RANGES: Array<[string, string]> = [["7d", "7 days"], ["30d", "30 days"], ["month", "This month"], ["lastmonth", "Last month"], ["90d", "90 days"], ["year", "This year"], ["all", "All time"]];
const DAY = 864e5;
const shift = (day: string, days: number) => istDay(new Date(Date.parse(day + "T12:00:00+05:30") + days * DAY));

export function rangeDates(range: string, now = new Date()): { from?: string; to?: string } {
  const today = istDay(now);
  switch (range) {
    case "7d": return { from: shift(today, -6), to: today };
    case "30d": return { from: shift(today, -29), to: today };
    case "90d": return { from: shift(today, -89), to: today };
    case "month": return { from: today.slice(0, 7) + "-01", to: today };
    case "lastmonth": { const first = today.slice(0, 7) + "-01"; const lastEnd = shift(first, -1); return { from: lastEnd.slice(0, 7) + "-01", to: lastEnd }; }
    case "year": return { from: today.slice(0, 4) + "-01-01", to: today };
    default: return {};
  }
}

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const isDay = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function parseFilters(sp: SP, now = new Date()): Filters {
  const from = one(sp.from), to = one(sp.to);
  const custom = isDay(from) || isDay(to);
  const range = custom ? "custom" : (RANGES.some(([k]) => k === one(sp.range)) ? one(sp.range)! : "30d");
  const dates = custom ? { from: isDay(from) ? from : undefined, to: isDay(to) ? to : undefined } : rangeDates(range, now);
  const dir = one(sp.dir);
  return { range, ...dates, bank: one(sp.bank), cat: one(sp.cat), dir: dir === "out" || dir === "in" ? dir : "all", q: one(sp.q) };
}

export function applyFilters(rows: Tx[], f: Filters): Tx[] {
  const q = f.q?.toLowerCase();
  return rows.filter((t) => {
    const day = istDay(t.occurred_at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    if (f.bank && bankOf(t) !== f.bank) return false;
    if (f.cat && t.category !== f.cat) return false;
    if (f.dir === "out" && !isOut(t)) return false;
    if (f.dir === "in" && !isIn(t)) return false;
    if (q && !`${t.merchant} ${t.category} ${t.description ?? ""} ${t.account_label ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Query string for links (export, drill-down). */
export function filterQuery(f: Filters, override: Partial<Filters> = {}): string {
  const m = { ...f, ...override }; const p = new URLSearchParams();
  if (m.range === "custom") { if (m.from) p.set("from", m.from); if (m.to) p.set("to", m.to); } else p.set("range", m.range);
  if (m.bank) p.set("bank", m.bank); if (m.cat) p.set("cat", m.cat); if (m.dir !== "all") p.set("dir", m.dir); if (m.q) p.set("q", m.q);
  return p.toString();
}
