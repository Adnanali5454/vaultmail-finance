import Link from "next/link";
import { CheckCheck, FilePlus2, Radio, ScrollText } from "lucide-react";
import { formatMoney } from "@/lib/analytics";
import { loadPasswordMap } from "@/lib/statement-passwords";
import { getCtx, loadRows } from "@/lib/server-data";
import { redirect } from "next/navigation";

type Stmt = { linkInfo?: string; status: string; imported: number; matched?: number; total?: number; liveOnly?: number; matchedDebit?: number; addedDebit?: number; debitTotal?: number; liveOnlyDebit?: number; from?: string; to?: string; label?: string; bank?: string };
type Msg = { id: string; subject: string | null; received_at: string | null; raw_metadata: { statementPdf?: Stmt } };
const m = (n: number) => formatMoney(n);
const STATUS: Record<string, [string, string]> = {
  imported: ["Tallied", "in"], no_password: ["Needs password", "warn"], locked: ["Wrong password", "out"], no_rows: ["No lines found", "warn"], no_pdf: ["No PDF in email", "warn"], link_failed: ["HDFC link failed", "out"], no_browser: ["Browser missing", "warn"], error: ["Retrying", "warn"],
};

export default async function Reconcile() {
  const c = await getCtx();
  if (!c) redirect("/login");
  const rows = c.wsId ? await loadRows(c.db, c.wsId) : [];
  const [{ data: msgs }, pw] = await Promise.all([
    c.db.from("email_messages").select("id,subject,received_at,raw_metadata").not("raw_metadata->statementPdf", "is", null).order("received_at", { ascending: false }).limit(300),
    c.wsId ? loadPasswordMap(c.db, c.wsId) : Promise.resolve({}),
  ]);
  const stmts = ((msgs ?? []) as Msg[]).filter((x) => x.raw_metadata?.statementPdf);
  const done = stmts.filter((x) => x.raw_metadata.statementPdf!.status === "imported");
  const sum = (k: keyof Stmt) => done.reduce((s, x) => s + Number(x.raw_metadata.statementPdf![k] ?? 0), 0);
  const added = rows.filter((t) => t.source === "statement").slice(0, 40);
  const hasPw = Object.keys(pw).length > 0;

  return (
    <>
      <div className="page-head"><div><h1 className="title">Reconcile</h1><p className="subtitle">Live alerts catch payments within 10 minutes. Each monthly statement is then checked against them — anything the alerts missed is added automatically.</p></div></div>

      <section className="card">
        <div className="flow">
          <div><b><Radio size={14} style={{ verticalAlign: -2 }} /> 1 · Live capture</b><span>UPI, card and bank alerts from your email, synced every 10 minutes.</span></div><i>→</i>
          <div><b><ScrollText size={14} style={{ verticalAlign: -2 }} /> 2 · Monthly statement</b><span>The locked PDF is unlocked with your saved password and read line by line.</span></div><i>→</i>
          <div><b><FilePlus2 size={14} style={{ verticalAlign: -2 }} /> 3 · Tally &amp; fill gaps</b><span>Matching lines are confirmed; missing lines are added and badged “from statement”.</span></div>
        </div>
      </section>

      {!hasPw && <section className="card sync failed"><div className="grow"><b>Add your statement PDF passwords to start reconciling</b><p>Each bank locks its PDFs. Save the password once and every new statement is unlocked and tallied automatically.</p></div><Link className="btn" href="/settings#statements">Add passwords</Link></section>}

      <div className="kpis">
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico brand"><ScrollText size={16} /></span>Statements tallied</div><div className="kpi-val">{done.length}</div><div className="kpi-sub">{sum("total")} statement lines read</div></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico in"><CheckCheck size={16} /></span>Already caught live</div><div className="kpi-val pos">{sum("matched")}</div><div className="kpi-sub">{m(sum("matchedDebit"))} of spending confirmed</div></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico warn"><FilePlus2 size={16} /></span>Added from statements</div><div className="kpi-val">{sum("imported")}</div><div className="kpi-sub">{m(sum("addedDebit"))} of spending that alerts missed</div></article>
        <article className="card kpi"><div className="kpi-top"><span className="kpi-ico out"><Radio size={16} /></span>Live-only</div><div className="kpi-val">{sum("liveOnly")}</div><div className="kpi-sub">in alerts but not on the statement ({m(sum("liveOnlyDebit"))})</div></article>
      </div>

      <section className="card">
        <div className="card-head"><div><h3>Statement by statement</h3><p className="hint">Coverage = how much of each statement live capture had already found.</p></div></div>
        {stmts.length ? <div className="scroll"><table>
          <thead><tr><th>Statement</th><th>Period</th><th className="num">Lines</th><th>Coverage</th><th className="num">Added</th><th className="num">Live-only</th><th>Status</th></tr></thead>
          <tbody>{stmts.map((x) => { const s = x.raw_metadata.statementPdf!; const [label, tone] = STATUS[s.status] ?? [s.status, "warn"]; const total = s.total ?? 0; const mt = s.matched ?? 0; const ad = s.imported ?? 0;
            return (<tr key={x.id}>
              <td><b>{s.label ?? s.bank ?? "Statement"}</b><small>{x.subject?.slice(0, 70)}</small></td>
              <td>{s.from ? `${s.from} → ${s.to}` : "—"}</td>
              <td className="num">{total || "—"}</td>
              <td>{total ? <div><div className="cover" role="img" aria-label={`${mt} matched, ${ad} added`}><i style={{ width: `${(mt / total) * 100}%`, background: "var(--in)" }} /><i style={{ width: `${(ad / total) * 100}%`, background: "var(--brand)" }} /></div><small>{Math.round((mt / total) * 100)}% caught live · statement debits {m(s.debitTotal ?? 0)}</small></div> : "—"}</td>
              <td className="num">{ad ? `+${ad}` : "—"}</td><td className="num">{s.liveOnly || "—"}</td>
              <td><span title={s.linkInfo} className={"pill " + (tone === "in" ? "credit" : tone === "out" ? "debit" : "transfer")}>{label}</span></td>
            </tr>); })}</tbody></table></div>
          : <div className="empty">No statements processed yet. Once a statement email arrives and its password is saved, it is tallied here.</div>}
      </section>

      <section className="card">
        <div className="card-head"><div><h3>Added from statements</h3><p className="hint">Payments live alerts did not catch. They are included in every total and chart.</p></div></div>
        {added.length ? <div className="scroll"><table><thead><tr><th>Merchant</th><th>Date</th><th>Account</th><th>Tag</th><th className="num">Amount</th></tr></thead>
          <tbody>{added.map((t) => <tr key={t.id}><td><b>{t.merchant}</b></td><td>{new Date(t.occurred_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit", timeZone: "Asia/Kolkata" })}</td><td>{t.account_label ?? "—"}</td><td>{t.category}</td><td className={"num " + (t.kind === "credit" ? "pos" : "")}>{t.kind === "credit" ? "+" : ""}{m(Number(t.amount))}</td></tr>)}</tbody></table></div>
          : <div className="empty">Nothing missing so far — or no statement has been tallied yet.</div>}
      </section>
    </>
  );
}
