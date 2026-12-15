"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Target, Trash2, Wand2 } from "lucide-react";
import type { BudgetStatus, Budget } from "@/lib/smart";
import { formatMoney } from "@/lib/analytics";

const TONE: Record<BudgetStatus["level"], string> = { ok: "var(--ok, #22c55e)", warn: "#f59e0b", "projected-over": "#f97316", over: "#ef4444" };
const NOTE: Record<BudgetStatus["level"], string> = { ok: "on track", warn: "nearly used", "projected-over": "on pace to overshoot", over: "over budget" };

export default function BudgetsCard({ status, suggestions, categories }: { status: BudgetStatus[]; suggestions: Budget[]; categories: string[] }) {
  const router = useRouter(); const [pending, start] = useTransition();
  const [cat, setCat] = useState(""); const [amt, setAmt] = useState(""); const [err, setErr] = useState("");

  async function call(method: "PUT" | "DELETE", payload: unknown) {
    setErr("");
    const res = await fetch("/api/budgets", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (!res.ok) { setErr((await res.json().catch(() => ({}))).error || "Something went wrong"); return false; }
    start(() => router.refresh()); return true;
  }
  const used = new Set(status.map((s) => s.category));
  const open = suggestions.filter((s) => !used.has(s.category));

  return (
    <section className="card">
      <div className="card-head"><div><h3><Target size={16} aria-hidden /> Monthly budgets</h3><p className="hint">Set a limit per category. You get a Telegram alert at 80% and 100%, and a warning when your pace says you will overshoot.</p></div></div>
      {status.length ? (
        <div className="barlist">
          {status.map((s) => (
            <div key={s.category} className="bar-row" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto" }}>
              <div className="lab"><span>{s.category}</span><small style={{ color: TONE[s.level] }}>{NOTE[s.level]}</small></div>
              <b>{formatMoney(s.spent)} <small className="muted">/ {formatMoney(s.budget)}</small></b>
              <button className="btn ghost sm" aria-label={`Remove ${s.category} budget`} disabled={pending} onClick={() => call("DELETE", { category: s.category })}><Trash2 size={13} /></button>
              <div style={{ gridColumn: "1 / -1", height: 7, borderRadius: 4, background: "rgba(255,255,255,.08)", overflow: "hidden", position: "relative" }}>
                <div style={{ width: `${Math.min(100, s.pct * 100)}%`, height: "100%", background: TONE[s.level] }} />
                {s.projected > s.budget && s.pct < 1 && <div title="projected month-end" style={{ position: "absolute", left: `${Math.min(100, (s.budget / s.projected) * 100)}%`, top: 0, bottom: 0, width: 2, background: "#fff" }} />}
              </div>
              <small className="muted" style={{ gridColumn: "1 / -1" }}>Projected month-end: {formatMoney(s.projected)}</small>
            </div>
          ))}
        </div>
      ) : <p className="muted">No budgets yet — add one below{open.length ? " or accept the suggestions" : ""}.</p>}
      <form className="btns" style={{ marginTop: 14 }} onSubmit={async (e) => { e.preventDefault(); if (await call("PUT", { category: cat, amount: Number(amt) })) { setCat(""); setAmt(""); } }}>
        <input list="budget-cats" placeholder="Category" value={cat} onChange={(e) => setCat(e.target.value)} required aria-label="Category" />
        <datalist id="budget-cats">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <input type="number" min="1" step="1" placeholder="Monthly ₹" value={amt} onChange={(e) => setAmt(e.target.value)} required aria-label="Monthly amount" />
        <button className="btn" disabled={pending}>Save budget</button>
      </form>
      {open.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <p className="hint"><Wand2 size={13} aria-hidden /> Suggested from your last 3 months:</p>
          <div className="btns">
            {open.map((s) => <button key={s.category} className="btn ghost sm" disabled={pending} onClick={() => call("PUT", { category: s.category, amount: s.amount })}>{s.category} · {formatMoney(s.amount)}</button>)}
          </div>
        </div>
      )}
      {err && <p className="err">{err}</p>}
    </section>
  );
}
