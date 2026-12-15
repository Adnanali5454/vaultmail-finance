"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole, Trash2 } from "lucide-react";

export default function StatementPasswordsCard({ banks }: { banks: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [bank, setBank] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function call(method: string, body: unknown, ok: string) {
    setMsg(null);
    const res = await fetch("/api/settings/statement-passwords", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ ok: false, text: d.error ?? "Something went wrong" }); return; }
    setMsg({ ok: true, text: ok }); setBank(""); setPassword(""); start(() => router.refresh());
  }

  return (
    <section className="card" id="statements">
      <h3><LockKeyhole size={16} aria-hidden /> Statement PDF passwords</h3>
      <p className="hint">Banks lock their monthly statement PDFs. Save each bank&apos;s password once — every new statement email is then unlocked and imported automatically. Encrypted on the server; never shown again.</p>
      {banks.length > 0 && banks.map((b) => (
        <div className="line" key={b}><span>{b}<small>password saved · used for every statement from this bank</small></span>
          <button className="icon" aria-label={`Remove password for ${b}`} disabled={pending} onClick={() => call("DELETE", { bank: b }, `Removed ${b}.`)}><Trash2 size={14} /></button></div>
      ))}
      <form className="row gap wrap" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); void call("POST", { bank, password }, `Saved for ${bank}. New statements will unlock automatically.`); }}>
        <input className="field" style={{ minWidth: 130, flex: "0 1 170px" }} type="text" value={bank} onChange={(e) => setBank(e.target.value)} placeholder="Bank, e.g. HDFC" aria-label="Bank name" autoComplete="off" />
        <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="PDF password" aria-label="PDF password" autoComplete="new-password" />
        <button className="btn sm" disabled={pending || bank.trim().length < 2 || !password}>Save password</button>
      </form>
      {msg && <p role="status" className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </section>
  );
}
