"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";

export type TelegramState = { connected: boolean; daily_summary: boolean; instant_alerts: boolean; summary_hour: number; tableMissing: boolean };

export default function TelegramCard({ initial }: { initial: TelegramState }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [token, setToken] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = initial;

  async function call(method: string, body?: unknown, okText?: string) {
    setMsg(null);
    const res = await fetch("/api/settings/telegram", { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMsg({ ok: false, text: data.error || "Something went wrong" });
    else { setMsg(okText ? { ok: true, text: okText } : null); setToken(""); start(() => router.refresh()); }
  }

  return (
    <section className="card" id="notifications">
      <h3><Send size={14} aria-hidden /> Telegram alerts &amp; daily summary</h3>
      {s.tableMissing ? (
        <p className="err">One-time setup: run <code>supabase/migrations/20261110_user_settings.sql</code> in the Supabase SQL editor, then reload.</p>
      ) : s.connected ? (
        <>
          <p className="muted">Connected. New bank/UPI transactions are sent instantly; a summary arrives daily.</p>
          <label className="check"><input type="checkbox" checked={s.instant_alerts} disabled={pending} onChange={(e) => call("PATCH", { instant_alerts: e.target.checked })} /> Alert on every new transaction</label>
          <label className="check"><input type="checkbox" checked={s.daily_summary} disabled={pending} onChange={(e) => call("PATCH", { daily_summary: e.target.checked })} /> Daily summary at
            <select value={s.summary_hour} disabled={pending} onChange={(e) => call("PATCH", { summary_hour: Number(e.target.value) })} aria-label="Summary hour (IST)">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00 IST</option>)}
            </select></label>
          <div className="btns">
            <button className="btn sm" disabled={pending} onClick={() => call("PATCH", { action: "test_summary" }, "Summary sent — check Telegram.")}>Send summary now</button>
            <button className="btn ghost sm" disabled={pending} onClick={() => call("DELETE", undefined, "Telegram disconnected.")}>Disconnect</button>
          </div>
        </>
      ) : (
        <>
          <ol className="steps">
            <li>In Telegram, open <b>@BotFather</b> → <code>/newbot</code> → copy the bot token.</li>
            <li>Open your new bot and press <b>Start</b>.</li>
            <li>Paste the token here.</li>
          </ol>
          <form className="row gap wrap" onSubmit={(e) => { e.preventDefault(); void call("POST", { botToken: token }, "Telegram connected — check your chat."); }}>
            <input className="field" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AA…" aria-label="Telegram bot token" autoComplete="off" spellCheck={false} />
            <button className="btn sm" disabled={pending || !token}>Connect</button>
          </form>
        </>
      )}
      {msg && <p role="status" className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </section>
  );
}
