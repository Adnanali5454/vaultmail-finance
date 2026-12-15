"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";

export default function ImportForm({ hasAi }: { hasAi: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); if (!file) return;
    setBusy(true); setMsg(null);
    const fd = new FormData(); fd.set("file", file); fd.set("label", label); if (password) fd.set("password", password);
    try {
      const res = await fetch("/api/import", { method: "POST", body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setMsg({ ok: false, text: d.error ?? "Import failed." });
      else { setMsg({ ok: true, text: `Read ${d.total} lines for “${d.label}”: ${d.matched} already caught by live alerts, ${d.imported} new added${d.duplicates ? `, ${d.duplicates} already imported before` : ""}.${d.note ? " " + d.note : ""}` }); setFile(null); start(() => router.refresh()); }
    } catch { setMsg({ ok: false, text: "Network error — try again." }); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="gap" style={{ display: "flex", flexDirection: "column" }}>
      <div className={"drop" + (over ? " over" : "")} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); setFile(e.dataTransfer.files?.[0] ?? null); }} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && input.current?.click()}>
        <FileUp size={26} aria-hidden /><b>{file ? file.name : "Drop a statement here, or click to choose"}</b>
        <span className="hint">CSV from net-banking{hasAi ? ", or a PDF (read by Claude)" : " · PDFs need a Claude API key"} · max 4 MB</span>
        <input ref={input} type="file" accept=".csv,.tsv,.txt,.pdf,text/csv,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <div className="chips">{["HDFC Bank", "Kotak Bank", "Bank of Maharashtra", "RBL Bank", "ICICI Bank", "SBI", "Axis Bank"].map((b) => <button type="button" key={b} className="chip" onClick={() => setLabel(b)}>{b}</button>)}</div>
      <div className="row gap wrap">
        <input className="field" type="text" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Bank / account name, e.g. HDFC Bank ·1234" aria-label="Bank and account name" maxLength={60} />
        <button className="btn" disabled={!file || busy}>{busy ? <><Loader2 size={15} className="spin" /> Importing…</> : "Import statement"}</button>
      </div>
      {file && /\.pdf$/i.test(file.name) && <input className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="PDF password (optional — saved passwords are tried automatically)" aria-label="PDF password" autoComplete="off" />}
      <p className="hint">Use the bank&apos;s name first (e.g. “HDFC Bank ·1234”) so it groups correctly on the Banks page. Importing the same file twice adds nothing. Foreign-currency lines are converted to ₹.</p>
      {msg && <p role="status" className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </form>
  );
}
