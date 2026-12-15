import { redirect } from "next/navigation";
import { AlertTriangle, CalendarClock, Repeat, Sparkles, TrendingUp } from "lucide-react";
import { getCtx, loadRows } from "@/lib/server-data";
import { formatMoney, pct } from "@/lib/analytics";
import { anomalies, budgetStatus, forecast, subscriptions, suggestBudgets, type Budget } from "@/lib/smart";
import BudgetsCard from "../../_components/budgets-card";

export const dynamic = "force-dynamic";
const m = formatMoney;
const fmtDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function Smart() {
  const c = await getCtx(); if (!c) redirect("/login");
  const all = c.wsId ? await loadRows(c.db, c.wsId) : [];
  const { data: bs } = c.wsId ? await c.db.from("budgets").select("category,monthly_amount").eq("workspace_id", c.wsId) : { data: [] };
  const budgets: Budget[] = (bs ?? []).map((b) => ({ category: b.category as string, amount: Number(b.monthly_amount) }));
  const now = new Date();
  const f = forecast(all, now), status = budgetStatus(all, budgets, now), flags = anomalies(all, now, 14), subs = subscriptions(all, now);
  const yearly = subs.reduce((s, x) => s + x.perYear, 0);
  const categories = [...new Set(all.map((t) => t.category))].filter((x) => x && x !== "Statement").sort();
  const delta = f.vsAvgPct;

  return (
    <>
      <div className="page-head"><div><h1 className="title">Smart insights</h1><p className="subtitle">Forecasts, budgets and things worth a second look — worked out from your own transactions.</p></div></div>

      <div className="kpis">
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico out"><TrendingUp size={16} /></span>Spent this month</div><div className="kpi-val">{m(f.spent)}</div><small className="muted">{f.daysLeft} days left</small></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico brand"><Sparkles size={16} /></span>Projected month-end</div><div className="kpi-val">{m(f.projected)}</div><small className="muted">likely {m(f.low, "INR", true)} – {m(f.high, "INR", true)}</small></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico warn"><CalendarClock size={16} /></span>vs your 3-month average</div>
          <div className={"kpi-val " + (delta === null ? "" : delta > 0.05 ? "neg" : "pos")}>{delta === null ? "—" : `${delta >= 0 ? "+" : "−"}${pct(Math.abs(delta))}`}</div><small className="muted">{f.avgPrev ? `average ${m(f.avgPrev)} / month` : "needs a full previous month"}</small></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico in"><Repeat size={16} /></span>Subscriptions</div><div className="kpi-val">{m(yearly, "INR", true)}<small> /yr</small></div><small className="muted">{subs.length} recurring charge{subs.length === 1 ? "" : "s"}</small></article>
      </div>

      <div className="g2e">
        <BudgetsCard status={status} suggestions={suggestBudgets(all, now)} categories={categories} />
        <section className="card">
          <div className="card-head"><div><h3><AlertTriangle size={16} aria-hidden /> Worth a second look</h3><p className="hint">Last 14 days: unusually large payments, possible double charges and price changes.</p></div></div>
          {flags.length ? flags.map((a) => (
            <div key={a.key} className="line"><span>{a.title}<small>{a.detail}</small></span><small className="muted">{fmtDay(a.day)}</small></div>
          )) : <p className="muted">Nothing unusual — spending looks normal.</p>}
        </section>
      </div>

      <section className="card">
        <div className="card-head"><div><h3><Repeat size={16} aria-hidden /> Subscriptions &amp; recurring bills</h3><p className="hint">Detected from steady, repeating charges. Charges that stopped are left out.</p></div></div>
        {subs.length ? subs.map((s) => (
          <div key={s.merchant} className="line">
            <span>{s.merchant}<small>{s.category} · {s.cadence} · next ~{fmtDay(s.nextDate)}{s.priceChange ? ` · price changed from ${m(s.priceChange.from)}` : ""}</small></span>
            <span style={{ textAlign: "right" }}><b>{m(s.amount)}</b><small>{m(s.perYear)} / year</small></span>
          </div>
        )) : <p className="muted">No repeating charges detected yet — they appear after 3 matching payments.</p>}
      </section>
    </>
  );
}
