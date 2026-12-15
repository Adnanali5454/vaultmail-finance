"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Sparkles, Wand2 } from "lucide-react";

const MODELS = [{ id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — best answers" }, { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — fastest, cheapest" }];
export type AiState = { connected: boolean; model: string };

export default function AiCard({ initial }: { initial: AiState }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [key, setKey] = useState("");
  const [model, setModel] = useState(initial.model);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function call(url: string, method: string, body?: unknown, ok?: string) {
    setMsg(null);
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg({ ok: false, text: d.error ?? "Something went wrong" }); return; }
    setMsg(ok ? { ok: true, text: typeof ok === "string" ? ok.replace("{n}", String(d.tagged ?? 0)).replace("{m}", String(d.merchants ?? 0)) : "" } : null); setKey(""); start(() => router.refresh());
  }

  return (
    <section className="card" id="ai">
      <h3><Sparkles size={16} aria-hidden /> Claude API</h3>
      <p className="hint">Powers “Ask AI”, PDF statement import and smart tagging. Your key is encrypted on the server and never shown again.</p>
      {initial.connected ? (<>
        <label className="check">Model
          <select value={model} disabled={pending} onChange={(e) => { setModel(e.target.value); void call("/api/settings/ai", "PATCH", { model: e.target.value }, "Model updated."); }}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
        <div className="btns">
          <button className="btn sm" disabled={pending} onClick={() => call("/api/ai/smart-tag", "POST", undefined, "Tagged {n} of {m} unknown merchants.")}><Wand2 size={14} /> Smart-tag untagged payments</button>
          <button className="btn ghost sm" disabled={pending} onClick={() => call("/api/settings/ai", "DELETE", undefined, "API key removed.")}>Remove key</button>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>New untagged payments are smart-tagged automatically after each sync.</p>
      </>) : (<>
        <ol className="steps"><li>Create a key at <b>console.anthropic.com → API keys</b>.</li><li>Paste it below — it starts with <code>sk-ant-</code>.</li></ol>
        <form className="row gap wrap" onSubmit={(e) => { e.preventDefault(); void call("/api/settings/ai", "POST", { apiKey: key, model }, "Connected — Ask AI is ready."); }}>
          <input className="field" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" aria-label="Anthropic API key" autoComplete="off" spellCheck={false} />
          <button className="btn" disabled={pending || key.length < 20}><KeyRound size={14} /> Verify &amp; save</button>
        </form>
      </>)}
      {msg && <p role="status" className={msg.ok ? "ok" : "err"}>{msg.text}</p>}
    </section>
  );
}
