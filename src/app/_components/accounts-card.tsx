"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Plus } from "lucide-react";

export type AccountRow = { id: string; email_address: string; status: string; last_synced_at: string | null; sync_error?: string | null };

export default function AccountsCard({ accounts }: { accounts: AccountRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  async function disconnect(a: AccountRow) {
    if (!confirm(`Disconnect ${a.email_address}? Its transactions stay in your dashboard; syncing from this inbox stops.`)) return;
    setErr("");
    const res = await fetch("/api/accounts/" + a.id, { method: "DELETE" });
    if (!res.ok) setErr((await res.json().catch(() => ({}))).error || "Could not disconnect");
    start(() => router.refresh());
  }
  return (
    <section className="card" id="accounts">
      <h3>Email connections</h3>
      <p className="muted">Only bank, card and UPI emails are read — nothing else is fetched. Read-only access.</p>
      {accounts.length ? accounts.map((a) => (
        <div key={a.id} className="line">
          <span><span className="row gap" style={{ gap: 6 }}><Mail size={13} aria-hidden />{a.email_address}</span>
            <small>{a.last_synced_at ? "synced " + new Date(a.last_synced_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "waiting for first sync"}{a.sync_error ? " · " + a.sync_error.slice(0, 90) : ""}</small></span>
          <span className="row gap">
            <b className={a.status === "connected" ? "pos" : "neg"}>{a.status.replace("_", " ")}</b>
            <button className="link" disabled={pending} onClick={() => disconnect(a)}>Disconnect</button>
          </span>
        </div>
      )) : <p className="muted" style={{ marginTop: 10 }}>No inbox connected yet.</p>}
      {err && <p role="alert" className="err">{err}</p>}
      <a className="btn ghost sm" href="/api/oauth/google"><Plus size={13} aria-hidden /> {accounts.length ? "Add another email" : "Connect Gmail"}</a>
      {accounts.length > 0 && <p className="muted" style={{ marginTop: 10 }}>Adding an email in Google Cloud “Testing” mode? Add it under OAuth consent screen → Test users first.</p>}
    </section>
  );
}
