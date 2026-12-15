"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Search, X } from "lucide-react";
import { bankOf, formatMoney, type Tx } from "@/lib/analytics";
import { bankColor } from "@/lib/theme";
import { CATEGORIES } from "@/lib/categorize";

type Tab = "untagged" | "pending_review" | "confirmed" | "ignored" | "all";
const TABS: Array<[Tab, string]> = [["untagged", "Needs tag"], ["pending_review", "Needs review"], ["confirmed", "Confirmed"], ["ignored", "Ignored"], ["all", "All"]];
const kindLabel: Record<string, string> = { debit: "Spend", fee: "Fee", credit: "Income", refund: "Refund", transfer: "Transfer", unknown: "Info" };

export default function TransactionsTable({ rows }: { rows: Tx[] }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(rows.some((r) => r.category === "Uncategorized" && r.kind !== "unknown") ? "untagged" : rows.some((r) => r.status === "pending_review") ? "pending_review" : "all");
  const [q, setQ] = useState("");
  const [pending, start] = useTransition();
  const [limit, setLimit] = useState(60);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  const counts = useMemo(() => ({
    untagged: rows.filter((r) => r.category === "Uncategorized" && r.kind !== "unknown" && r.status !== "ignored").length,
    pending_review: rows.filter((r) => r.status === "pending_review").length,
    confirmed: rows.filter((r) => r.status === "confirmed").length,
    ignored: rows.filter((r) => r.status === "ignored").length, all: rows.length,
  }), [rows]);
  const shown = useMemo(() => rows.filter((r) =>
    (tab === "all" || (tab === "untagged" ? r.category === "Uncategorized" && r.kind !== "unknown" && r.status !== "ignored" : r.status === tab)) && (!q || (r.merchant + " " + r.category + " " + (r.description ?? "")).toLowerCase().includes(q.toLowerCase()))), [rows, tab, q]);

  async function call(url: string, init: RequestInit, done?: (d: any) => void) {
    setErr(""); setNote("");
    const res = await fetch(url, { ...init, headers: { "content-type": "application/json" } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(data.error || "Action failed"); return; }
    done?.(data); start(() => router.refresh());
  }
  const setStatus = (id: string, status: string) => call("/api/transactions/" + id, { method: "PATCH", body: JSON.stringify({ status }) });
  const retag = (t: Tx, category: string) => call("/api/transactions/" + t.id, { method: "PATCH", body: JSON.stringify({ category, applyToMerchant: true }) },
    (d) => setNote(`Tagged ${d.retagged} transaction${d.retagged === 1 ? "" : "s"} from ${t.merchant} as ${category}. Future ones are tagged automatically.`));
  const bulk = (action: string, label: string) => call("/api/transactions/bulk", { method: "POST", body: JSON.stringify({ action }) }, (d) => setNote(`${d.updated} ${label}`));

  return (
    <section className="card" id="transactions">
      <div className="row between wrap">
        <div><h3>Transactions</h3><p className="muted">Taken straight from your bank and UPI emails. Re-tag a merchant once and every past and future payment follows.</p></div>
        <label className="search"><Search size={14} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchant or category" aria-label="Search transactions" /></label>
      </div>
      <div className="row wrap gap">
        <div className="tabs" role="tablist">
          {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label} <span>{counts[k]}</span></button>)}
        </div>
        {counts.pending_review > 0 && (
          <div className="btns">
            <button className="btn sm" disabled={pending} onClick={() => bulk("confirm_high_confidence", "items confirmed")}>Confirm likely-correct</button>
          </div>
        )}
      </div>
      {(err || note) && <p role="status" className={err ? "err" : "ok"}>{err || note}</p>}
      {shown.length ? (
        <div className="scroll">
          <table>
            <thead><tr><th>Merchant</th><th>Date</th><th>Bank</th><th>Category</th><th>Type</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {shown.slice(0, limit).map((t) => (
                <tr key={t.id}>
                  <td><b>{t.merchant}{t.source === "statement" && <span className="pill added" title="Live alerts missed this one; it was added from your monthly statement">from statement</span>}</b>{t.description && <small>{t.description}</small>}</td>
                  <td>{new Date(t.occurred_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" })}</td>
                  <td><span className="row" style={{ gap: 7 }}><i className="dot" style={{ background: bankColor(bankOf(t)) }} />{t.account_label ?? "—"}</span></td>
                  <td>{t.kind === "unknown" || t.category === "Credit card payment" ? <span className="muted">{t.category}</span> : (
                    <select className={"cat" + (t.category === "Uncategorized" ? " warn" : "")} value={t.category} disabled={pending} aria-label={"Category for " + t.merchant} onChange={(e) => retag(t, e.target.value)}>
                      {CATEGORIES.filter((c) => c !== "Statement" && c !== "Credit card payment").map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>)}</td>
                  <td><span className={"pill " + t.kind}>{kindLabel[t.kind] ?? t.kind}</span></td>
                  <td className={"num " + (t.kind === "credit" || t.kind === "refund" ? "pos" : "")}>{t.kind === "credit" || t.kind === "refund" ? "+" : ""}{formatMoney(Number(t.amount), t.currency)}</td>
                  <td className="actions">
                    {t.status === "pending_review" ? (<>
                      <button className="icon good" disabled={pending} aria-label={"Confirm " + t.merchant} onClick={() => setStatus(t.id, "confirmed")}><Check size={15} /></button>
                      <button className="icon" disabled={pending} aria-label={"Ignore " + t.merchant} onClick={() => setStatus(t.id, "ignored")}><X size={15} /></button>
                    </>) : <button className="link" disabled={pending} onClick={() => setStatus(t.id, "pending_review")}>{t.status === "confirmed" ? "Confirmed · undo" : "Restore"}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > limit && <div style={{ textAlign: "center", padding: 14 }}><button className="btn ghost sm" onClick={() => setLimit((l) => l + 100)}>Show more ({shown.length - limit} left)</button></div>}
        </div>
      ) : <div className="empty">{rows.length ? "Nothing matches this view." : "No transactions yet — run a sync to scan your inbox."}</div>}
    </section>
  );
}
