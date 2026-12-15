import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CalendarClock, Hash, Lightbulb, Scale } from "lucide-react";
import { dailySpend, formatMoney, insights, istDay, upcomingDues } from "@/lib/analytics";
import { bankColor, categoryColor, initials } from "@/lib/theme";
import { pageData, type SP } from "@/lib/page-data";
import FilterBar from "../_components/filter-bar";
import { CashflowChart, CategoryDonut } from "../_components/charts";
import { BarList, Sparkline, SpendCalendar } from "../_components/viz";
import CountUp from "../_components/count-up";

export default async function Overview({ searchParams }: { searchParams: SP }) {
  const { all, rows, filters, summary: s, banks, categories } = await pageData(searchParams);
  const m = formatMoney;
  const dues = upcomingDues(all);
  const spark = (k: "spend" | "income") => s.months.map((x) => x[k]);
  const tips = insights(s);

  return (
    <>
      <div className="page-head">
        <div><h1 className="title">Overview</h1><p className="subtitle">Where your money came from and where it went — in rupees, straight from your bank and UPI emails.</p></div>
      </div>
      <FilterBar filters={filters} banks={banks} categories={categories} count={rows.length} />

      <div className="kpis">
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico out"><ArrowUpRight size={16} /></span>Money out</div><div className="kpi-val"><CountUp value={s.spend} /></div><div className="kpi-sub">{s.spendCount} payments · avg {m(s.spendCount ? s.spend / s.spendCount : 0)}</div><Sparkline values={spark("spend")} color="#e5484d" /></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico in"><ArrowDownLeft size={16} /></span>Money in</div><div className="kpi-val"><CountUp value={s.income} /></div><div className="kpi-sub">Salary, credits and refunds</div><Sparkline values={spark("income")} color="#12a150" /></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico brand"><Scale size={16} /></span>Net</div><div className={"kpi-val " + (s.net >= 0 ? "pos" : "neg")}>{s.net >= 0 ? "+" : "−"}<CountUp value={Math.abs(s.net)} /></div><div className="kpi-sub">{s.net >= 0 ? "You kept more than you spent" : "You spent more than came in"}</div></article>
        {dues[0]
          ? <article className="card kpi"><div className="kpi-top"><span className="kpi-ico warn"><CalendarClock size={16} /></span>Next card bill</div><div className="kpi-val">{m(dues[0].amount)}</div><div className="kpi-sub">{dues[0].merchant} · due {new Date(dues[0].due + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })}</div></article>
          : <article className="card kpi"><div className="kpi-top"><span className="kpi-ico brand"><Hash size={16} /></span>Transactions</div><div className="kpi-val">{s.count}</div><div className="kpi-sub">{s.untagged ? `${s.untagged} need a tag` : "All tagged"}</div></article>}
      </div>

      {!rows.length ? (
        <section className="card empty"><h3 style={{ justifyContent: "center" }}>Nothing in this view yet</h3><p className="hint">Widen the date range above, or wait for the first sync to finish. Only bank and UPI emails are read.</p></section>
      ) : (<>
        <div className="g2">
          <section className="card"><div className="card-head"><div><h3>Money in vs out</h3><p className="hint">Month by month — green is money in, red is money out.</p></div></div><CashflowChart data={s.months} /></section>
          <section className="card"><div className="card-head"><div><h3>Where it went</h3><p className="hint">Spending by tag.</p></div></div><CategoryDonut data={s.categories} /></section>
        </div>

        <section className="card">
          <div className="card-head"><div><h3>Spending calendar</h3><p className="hint">Each square is a day — the darker, the more you spent. Hover for the amount.</p></div></div>
          <SpendCalendar daily={dailySpend(rows)} today={istDay(new Date())} />
        </section>

        <div className="g2e">
          <section className="card">
            <div className="card-head"><div><h3>Your banks</h3><p className="hint">Spending by bank.</p></div><Link className="btn ghost sm" href="/banks">See all</Link></div>
            <BarList items={s.banks.filter((b) => b.spent > 0).slice(0, 5).map((b) => ({ name: b.bank, value: b.spent, sub: `${b.count} txns`, color: bankColor(b.bank) }))} />
            <div className="row gap wrap" style={{ marginTop: 14 }}>{s.banks.slice(0, 5).map((b) => <span key={b.bank} className="row" style={{ gap: 6, fontSize: 12 }}><span className="bank-logo" style={{ background: bankColor(b.bank), width: 22, height: 22, borderRadius: 7, fontSize: 9 }}>{initials(b.bank)}</span>{b.bank}</span>)}</div>
          </section>
          <section className="card"><div className="card-head"><div><h3>Who you pay most</h3><p className="hint">Top merchants by amount.</p></div></div>
            <BarList items={s.merchants.slice(0, 6).map((x) => ({ name: x.name, value: x.value, sub: `${x.count}×` }))} color="var(--brand)" />
          </section>
        </div>

        <div className="g2e">
          <section className="card"><div className="card-head"><div><h3><Lightbulb size={16} aria-hidden /> What stands out</h3><p className="hint">Plain-English observations from your data.</p></div></div>
            <div className="insights">{tips.length ? tips.map((t) => <div className="insight" key={t}><i><Lightbulb size={14} /></i><span>{t}</span></div>) : <p className="muted">More insights appear as data comes in.</p>}</div>
          </section>
          <section className="card"><div className="card-head"><div><h3>Recurring &amp; upcoming</h3><p className="hint">Subscriptions and card bills.</p></div></div>
            {dues.map((d) => <div key={d.due + d.merchant} className="line"><span>{d.merchant} card bill<small>due {d.due}</small></span><b className="neg">{m(d.amount)}</b></div>)}
            {s.recurring.map((r) => <div key={r.merchant} className="line"><span>{r.merchant}<small>{r.months} months · <i className="dot" style={{ display: "inline-block", background: categoryColor(r.category), marginRight: 4 }} />{r.category}</small></span><b>{m(r.amount)}<small>/ month</small></b></div>)}
            {!dues.length && !s.recurring.length && <p className="muted">Subscriptions show up once a merchant bills you in two or more months.</p>}
          </section>
        </div>
      </>)}
    </>
  );
}
