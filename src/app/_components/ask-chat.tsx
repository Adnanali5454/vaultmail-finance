"use client";
import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizonal, Sparkles } from "lucide-react";

type Msg = { role: "user" | "assistant"; content: string; queries?: number };

export default function AskChat({ suggestions, initial }: { suggestions: string[]; initial?: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState(initial ?? "");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  async function ask(text: string) {
    const question = text.trim(); if (!question || busy) return;
    const history = msgs.map(({ role, content }) => ({ role, content }));
    setMsgs((m) => [...m, { role: "user", content: question }]); setQ(""); setBusy(true);
    try {
      const res = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, history }) });
      const data = await res.json().catch(() => ({}));
      setMsgs((m) => [...m, { role: "assistant", content: res.ok ? data.answer : "⚠️ " + (data.error ?? "Something went wrong."), queries: data.queries }]);
    } catch { setMsgs((m) => [...m, { role: "assistant", content: "⚠️ Network error. Try again." }]); }
    finally { setBusy(false); }
  }

  return (
    <>
      <section className="card chat" aria-live="polite">
        {!msgs.length && (
          <div style={{ margin: "auto", textAlign: "center", maxWidth: 520 }}>
            <div className="kpi-ico brand" style={{ margin: "0 auto 12px", width: 44, height: 44, borderRadius: 14 }}><Sparkles size={22} /></div>
            <h3 style={{ justifyContent: "center", fontSize: 18 }}>Ask anything about your money</h3>
            <p className="hint" style={{ margin: "6px 0 16px" }}>Answers are calculated from your real transactions, in ₹.</p>
            <div className="chips" style={{ justifyContent: "center" }}>{suggestions.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => <div key={i} className={"bubble " + (m.role === "user" ? "user" : "ai")}>{m.content}{m.role === "assistant" && m.queries ? <small>Calculated from your data · {m.queries} lookup{m.queries > 1 ? "s" : ""}</small> : null}</div>)}
        {busy && <div className="bubble ai"><Loader2 size={15} className="spin" style={{ verticalAlign: -2 }} /> Looking through your transactions…</div>}
        <div ref={end} />
      </section>
      <form className="ask-box" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How much did I spend on fuel last month?" aria-label="Your question" maxLength={600} />
        <button className="btn" disabled={busy || q.trim().length < 2}><SendHorizonal size={15} /> Ask</button>
      </form>
    </>
  );
}
