import Link from "next/link";
import { ArrowLeft, Crown, MessageSquareText, Repeat2 } from "lucide-react";
import { formatMoney, pct, type BankStat } from "@/lib/analytics";
import { filterQuery } from "@/lib/filters";
import { bankColor, categoryColor, initials } from "@/lib/theme";
import { pageData, type SP } from "@/lib/page-data";
import FilterBar from "../../_components/filter-bar";
import { CashflowChart, CategoryDonut } from "../../_components/charts";
import { BarList } from "../../_components/viz";

const m = (n: number) => formatMoney(n);

function Stack({ b }: { b: BankStat }) {
  const top = b.categories.slice(0, 5);
  const rest = b.spent - top.reduce((s, c) => s + c.value, 0);
  const parts = [...top, ...(rest > 1 ? [{ name: "Other", value: rest }] : [])];
  if (!b.spent) return <div className="stack" />;
  return (<>
    <div className="stack" role="img" aria-label={`${b.bank} spending by tag`}>{parts.map((c) => <i key={c.name} title={`${c.name}: ${m(c.value)}`} style={{ width: `${(c.value / b.spent) * 100}%`, background: c.name === "Other" ? "var(--faint)" : categoryColor(c.name) }} />)}</div>
    <div className="stack-legend">{top.slice(0, 4).map((c) => <span key={c.name}><i className="dot" style={{ background: categoryColor(c.name), width: 8, height: 8 }} />{c.name} {pct(c.value / b.spent)}</span>)}</div>
  </>);
}

export default async function Banks({ searchParams }: { searchParams: SP }) {
  const { all, rows, filters, summary: s, banks, categories } = await pageData(searchParams);
  const sel = filters.bank ? s.banks.find((b) => b.bank === filters.bank) : undefined;
  const mostUsed = [...s.banks].sort((a, b) => b.count - a.count)[0]?.bank;
  const topSpend = s.banks.find((b) => b.spent > 0)?.bank;
  const cols = s.categories.slice(0, 6).map((c) => c.name);
  const q = (bank?: string) => `/banks?${filterQuery(filters, { bank })}`;
  void all;

  return (
    <>
      <div className="page-head">
        <div><h1 className="title">{sel ? sel.bank : "Banks"}</h1><p className="subtitle">{sel ? "Everything for this bank — what you spent, on what, and where." : "Which banks you use most, how much goes through each, and what you spend it on."}</p></div>
        {sel && <div className="btns"><Link className="btn ghost sm" href={q(undefined)}><ArrowLeft size={14} /> All banks</Link><Link className="btn sm" href={`/ask?q=${encodeURIComponent(`How much did I spend on ${sel.bank} and what were the biggest payments?`)}`}><MessageSquareText size={14} /> Ask AI about this bank</Link></div>}
      </div>
      <FilterBar filters={filters} banks={banks} categories={categories} count={rows.length} />

      {!s.banks.length ? <section className="card empty"><h3 style={{ justifyContent: "center" }}>No bank activity in this view</h3><p className="hint">Try a wider date range.</p></section> : sel ? (<>
        <div className="kpis">
          <article className="card kpi"><div className="kpi-top">Spent</div><div className="kpi-val">{m(sel.spent)}</div><div className="kpi-sub">{pct(sel.share)} of all spending</div></article>
          <article className="card kpi"><div className="kpi-top">Received</div><div className="kpi-val pos">{m(sel.received)}</div><div className="kpi-sub">Credits and refunds</div></article>
          <article className="card kpi"><div className="kpi-top">Transactions</div><div className="kpi-val">{sel.count}</div><div className="kpi-sub">{sel.bank === mostUsed ? "Your most-used bank" : "in this view"}</div></article>
          <article className="card kpi"><div className="kpi-top">Average payment</div><div className="kpi-val">{m(sel.avg)}</div><div className="kpi-sub">{sel.topCategory ? `Mostly ${sel.topCategory}` : ""}</div></article>
        </div>
        <div className="g2">
          <section className="card"><div className="card-head"><div><h3>Month by month</h3><p className="hint">{sel.bank} money in and out.</p></div></div><CashflowChart data={s.months} /></section>
          <section className="card"><div className="card-head"><div><h3>What it&apos;s spent on</h3></div></div><CategoryDonut data={sel.categories} /></section>
        </div>
        <div className="g2e">
          <section className="card"><div className="card-head"><div><h3>Top merchants</h3></div></div><BarList items={s.merchants.map((x) => ({ name: x.name, value: x.value, sub: `${x.count}×` }))} color={bankColor(sel.bank)} /></section>
          <section className="card"><div className="card-head"><div><h3>Cards &amp; accounts</h3><p className="hint">Split by the last digits in the alert.</p></div></div>
            <BarList items={sel.cards.map((c) => ({ name: c.label, value: c.spent, sub: `${c.count} payments` }))} color={bankColor(sel.bank)} /></section>
        </div>
      </>) : (<>
        <div className="bank-grid">
          {s.banks.map((b) => (
            <Link key={b.bank} href={q(b.bank)} className="card bank-card" style={{ ["--bank" as string]: bankColor(b.bank) }} aria-label={`Open ${b.bank}`}>
              <div className="bank-head">
                <div className="bank-logo" style={{ background: bankColor(b.bank) }}>{initials(b.bank)}</div>
                <div><h4>{b.bank}</h4><small>{b.cards.length} card/account{b.cards.length === 1 ? "" : "s"} · {pct(b.share)} of spending</small></div>
                {b.bank === topSpend ? <span className="badge"><Crown size={11} style={{ verticalAlign: -1 }} /> Most spent</span> : b.bank === mostUsed ? <span className="badge"><Repeat2 size={11} style={{ verticalAlign: -1 }} /> Most used</span> : null}
              </div>
              <div className="bank-nums"><div><small>Spent</small><b>{m(b.spent)}</b></div><div><small>Received</small><b className="pos">{m(b.received)}</b></div><div><small>Txns</small><b>{b.count}</b></div></div>
              <Stack b={b} />
            </Link>
          ))}
        </div>

        <div className="g2e">
          <section className="card"><div className="card-head"><div><h3>Spend by bank</h3><p className="hint">Who handles most of your money out.</p></div></div>
            <BarList items={s.banks.filter((b) => b.spent > 0).map((b) => ({ name: b.bank, value: b.spent, sub: `${b.spendCount} payments`, color: bankColor(b.bank) }))} /></section>
          <section className="card"><div className="card-head"><div><h3>Transactions by bank</h3><p className="hint">Which bank you use most often.</p></div></div>
            <BarList unit="count" items={[...s.banks].sort((a, b) => b.count - a.count).map((b) => ({ name: b.bank, value: b.count, color: bankColor(b.bank) }))} />
          </section>
        </div>

        <section className="card">
          <div className="card-head"><div><h3>Bank × tag</h3><p className="hint">Darker cell = more spent. Shows what each bank is used for.</p></div></div>
          <div className="scroll"><table>
            <thead><tr><th>Bank</th>{cols.map((c) => <th key={c} className="num">{c}</th>)}<th className="num">Total</th></tr></thead>
            <tbody>{s.banks.filter((b) => b.spent > 0).map((b) => (
              <tr key={b.bank}><td><b>{b.bank}</b></td>
                {cols.map((c) => { const v = b.categories.find((x) => x.name === c)?.value ?? 0; return <td key={c} className="num" style={{ background: v ? `color-mix(in srgb, ${categoryColor(c)} ${Math.round(12 + (v / b.spent) * 55)}%, transparent)` : undefined }}>{v ? m(v) : "—"}</td>; })}
                <td className="num">{m(b.spent)}</td></tr>))}
            </tbody></table></div>
        </section>
      </>)}
    </>
  );
}
