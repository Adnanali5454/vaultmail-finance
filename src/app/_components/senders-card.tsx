"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Radar, Plus, X } from "lucide-react";

type Cand = { domain: string; count: number; sample: string; account: string };

export default function SendersCard({ allowed }: { allowed: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [domain, setDomain] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function scan() {
    setScanning(true); setMsg(null);
    const res = await fetch("/api/senders"); const d = await res.json().catch(() => ({}));
    setScanning(false);
    if (!res.ok) setMsg({ ok: false, text: d.error ?? "Scan failed" }); else setCands(d.candidates);
  }
  async function call(method: string, dom: string, ok: string) {
    setMsg(null);
    const res = await fetch("/api/senders", { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ domain: dom }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ ok: false, text: d.error ?? "Failed" }); return; }
    setMsg({ ok: true, text: ok }); setCands((c) => c?.filter((x) => x.domain !== dom) ?? null); setDomain(""); start(() => router.refresh());
  }
  return (
    <section className="card" id="senders">
      <h3><Radar size={16} aria-hidden /> Bank senders</h3>
      <p className="hint">Only mail from known banks and UPI apps is read. If a bank is missing (Kotak, Bank of Maharashtra, a credit-card issuer…), scan your inboxes and allow its sender with one click.</p>
      {allowed.map((d) => <div className="line" key={d}><span>{d}<small>allowed by you</small></span><button className="icon" aria-label={`Remove ${d}`} disabled={pending} onClick={() => call("DELETE", d, `Removed ${d}.`)}><X size={14} /></button></div>)}
      <div className="btns" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={scan} disabled={scanning}><Radar size={14} /> {scanning ? "Scanning your inboxes…" : "Find banks I’m missing"}</button>
      </div>
      {cands && (cands.length ? cands.map((c) => (
        <div className="line" key={c.domain}><span>{c.domain}<small>{c.count} mail{c.count > 1 ? "s" : ""} · e.g. “{c.sample}” · {c.account}</small></span>
          <button className="btn sm" disabled={pending} onClick={() => call("POST", c.domain, `Allowed ${c.domain}. It will be included in the next sync.`)}><Plus size={13} /> Allow</button></div>
      )) : <p className="muted" style={{ marginTop: 10 }}>No unknown bank-like senders found in the last 5 months.</p>)}
      <form className="row gap wrap" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void call("POST", domain.trim(), `Allowed ${domain.trim()}.`); }}>
        <input className="field" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="or type a domain, e.g. kotak.bank.in" aria-label="Sender domain" />
        <button className="btn ghost sm" disabled={pending || domain.trim().length < 4}>Allow</button>
      </form>
      {msg && <p role="status" className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </section>
  );
}
