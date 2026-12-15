import Link from "next/link";
import { formatMoney, isOut, istDay, pct } from "@/lib/analytics";
import { filterQuery } from "@/lib/filters";
import { categoryColor } from "@/lib/theme";
import { pageData, type SP } from "@/lib/page-data";
import FilterBar from "../../_components/filter-bar";
import { Sparkline } from "../../_components/viz";

export default async function Tags({ searchParams }: { searchParams: SP }) {
  const { rows, filters, summary: s, banks, categories } = await pageData(searchParams);
  const out = rows.filter((t) => isOut(t) && t.status !== "ignored" && t.status !== "duplicate");
  const monthKeys = s.months.map((x) => x.month);
  const by = new Map<string, typeof out>();
  for (const t of out) by.set(t.category, [...(by.get(t.category) ?? []), t]);
  const tags = [...by].map(([name, list]) => {
    const total = list.reduce((a, t) => a + Number(t.amount), 0);
    const series = monthKeys.map((m) => list.filter((t) => istDay(t.occurred_at).startsWith(m)).reduce((a, t) => a + Number(t.amount), 0));
    const mer = new Map<string, number>(); for (const t of list) mer.set(t.merchant, (mer.get(t.merchant) ?? 0) + Number(t.amount));
    return { name, total, count: list.length, series, top: [...mer].sort((a, b) => b[1] - a[1]).slice(0, 3) };
  }).sort((a, b) => b.total - a.total);

  return (
    <>
      <div className="page-head"><div><h1 className="title">Tags</h1><p className="subtitle">Exactly how much goes to petrol, healthcare, food and everything else — tagged automatically, corrected once, remembered forever.</p></div></div>
      <FilterBar filters={filters} banks={banks} categories={categories} count={rows.length} hideDir />
      {!tags.length ? <section className="card empty">No spending in this view.</section> : (
        <div className="tag-grid">
          {tags.map((t) => (
            <Link key={t.name} className="card tag-card" style={{ ["--tag" as string]: categoryColor(t.name) }} href={`/transactions?${filterQuery(filters, { cat: t.name })}`}>
              <div className="tag-top"><i className="tag-dot" /><b>{t.name}</b><span className="tag-pct">{pct(s.spend ? t.total / s.spend : 0)}</span></div>
              <div className="tag-amt num-display">{formatMoney(t.total)}</div>
              <div className="tag-meta">{t.count} payment{t.count > 1 ? "s" : ""} · avg {formatMoney(t.total / t.count)}</div>
              <Sparkline values={t.series} color={categoryColor(t.name)} />
              <div className="tag-fill"><span style={{ width: `${s.spend ? Math.max(3, (t.total / s.spend) * 100) : 0}%` }} /></div>
              <ul className="tag-top3">{t.top.map(([m, v]) => <li key={m}><span>{m}</span><b>{formatMoney(v)}</b></li>)}</ul>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
