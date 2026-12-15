import { Download, ExternalLink, FileSpreadsheet, FileUp, Mail } from "lucide-react";
import { formatMoney } from "@/lib/analytics";
import { filterQuery } from "@/lib/filters";
import { loadAi } from "@/lib/ai";
import { pageData, type SP } from "@/lib/page-data";
import FilterBar from "../../_components/filter-bar";
import ImportForm from "../../_components/import-form";

type StatementMsg = { id: string; provider_message_id: string; subject: string | null; received_at: string | null; email_account_id: string; raw_metadata: { statement?: { bank: string; totalDue?: number; minDue?: number; dueDate?: string; last4?: string } } };

export default async function Reports({ searchParams }: { searchParams: SP }) {
  const { c, rows, filters, banks, categories } = await pageData(searchParams);
  const ai = c.wsId ? await loadAi(c.db, c.wsId) : null;
  const [{ data: msgs }, { data: accts }] = await Promise.all([
    c.db.from("email_messages").select("id,provider_message_id,subject,received_at,email_account_id,raw_metadata").like("parse_status", "parsed_v%").order("received_at", { ascending: false }).limit(150),
    c.db.from("email_accounts").select("id,email_address"),
  ]);
  const email = new Map((accts ?? []).map((a) => [a.id, a.email_address as string]));
  const statements = ((msgs ?? []) as StatementMsg[]).filter((x) => x.raw_metadata?.statement).slice(0, 12);
  const qs = filterQuery(filters);

  return (
    <>
      <div className="page-head"><div><h1 className="title">Reports &amp; import</h1><p className="subtitle">Download your data for the period you choose, bring in statements from other sources, and open the statements your banks emailed you.</p></div></div>
      <FilterBar filters={filters} banks={banks} categories={categories} count={rows.length} />
      <div className="g2e">
        <section className="card">
          <div className="card-head"><div><h3><Download size={16} aria-hidden /> Export report</h3><p className="hint">Uses the filters above — {rows.length} transactions selected. Opens in Excel / Google Sheets.</p></div></div>
          <div className="btns">
            <a className="btn" href={`/api/export?kind=transactions&${qs}`}><FileSpreadsheet size={15} /> All transactions (CSV)</a>
            <a className="btn ghost" href={`/api/export?kind=summary&${qs}`}>Bank × tag summary (CSV)</a>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><div><h3><FileUp size={16} aria-hidden /> Import a statement</h3><p className="hint">Add bank or card statements the emails didn&apos;t cover (older months, other banks).</p></div></div>
          <ImportForm hasAi={!!ai} />
        </section>
      </div>
      <section className="card">
        <div className="card-head"><div><h3><Mail size={16} aria-hidden /> Statements from your email</h3><p className="hint">Totals read from the email. The PDF is password-protected by your bank — open it in Gmail.</p></div></div>
        {statements.length ? statements.map((x) => { const s = x.raw_metadata.statement!; const mail = email.get(x.email_account_id);
          return (
            <div key={x.id} className="line">
              <span>{x.subject?.slice(0, 80) ?? `${s.bank} statement`}<small>{s.bank}{s.last4 ? ` ·${s.last4}` : ""} · received {x.received_at ? new Date(x.received_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—"}</small></span>
              <span className="row gap" style={{ flexDirection: "row", alignItems: "center" }}>
                <span style={{ textAlign: "right" }}><b>{s.totalDue !== undefined ? formatMoney(s.totalDue) : "—"}</b><small>{s.dueDate ? `due ${s.dueDate}` : "total due"}{s.minDue !== undefined ? ` · min ${formatMoney(s.minDue)}` : ""}</small></span>
                {mail && <a className="btn ghost sm" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/u/${encodeURIComponent(mail)}/#all/${x.provider_message_id}`}><ExternalLink size={13} /> Open</a>}
              </span>
            </div>);
        }) : <p className="muted">No statement emails found yet.</p>}
      </section>
    </>
  );
}
