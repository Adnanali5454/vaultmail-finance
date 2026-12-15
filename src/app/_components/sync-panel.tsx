"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";

type Totals = { scanned: number; inserted: number; skipped: number; errors: number };
type Props = { connected: boolean; needsReauth: boolean; autoMode: "rescan" | "new" | null; lastSynced: string | null; lastError: string | null };
const EVERY_MS = 10 * 60_000;

/** Syncs every connected inbox in budgeted chunks, auto-runs on load and every 10 minutes while the page is open. */
export default function SyncPanel({ connected, needsReauth, autoMode, lastSynced, lastError }: Props) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "done" | "failed">(lastError ? "failed" : "idle");
  const [msg, setMsg] = useState(lastError ?? "");
  const [totals, setTotals] = useState<Totals | null>(null);
  const [reauth, setReauth] = useState(needsReauth);
  const busy = useRef(false);

  const run = useCallback(async (mode: "new" | "rescan", quiet = false) => {
    if (busy.current) return;
    busy.current = true; if (!quiet) { setState("running"); setTotals(null); } setReauth(false);
    const sum: Totals = { scanned: 0, inserted: 0, skipped: 0, errors: 0 };
    try {
      for (let chunk = 1; chunk <= 12; chunk++) {
        if (!quiet) setMsg(chunk === 1 ? "Reading bank and UPI emails from your inboxes…" : `Still reading older emails (batch ${chunk})…`);
        const res = await fetch("/api/sync/initial", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) { if (data.reauth) setReauth(true); throw new Error(data.error || "Sync failed."); }
        for (const k of Object.keys(sum) as Array<keyof Totals>) sum[k] += Number(data[k] ?? 0);
        if (!quiet) setTotals({ ...sum });
        router.refresh();
        if (!data.hasMore) break;
        await new Promise((r) => setTimeout(r, 3000)); // be gentle with Gmail's per-minute quota
      }
      setState("done"); setMsg("Up to date · " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      setState("failed"); setMsg(e instanceof Error ? e.message : "Sync failed.");
    } finally { busy.current = false; router.refresh(); }
  }, [router]);

  // First load: backfill when needed, else a quick catch-up.
  useEffect(() => {
    const key = "vm-autosync";
    const params = new URLSearchParams(window.location.search);
    const fromOAuth = params.get("connected") === "google";
    if (fromOAuth) window.history.replaceState({}, "", window.location.pathname);
    if (!connected || (!autoMode && !fromOAuth)) return;
    try { if (!fromOAuth && sessionStorage.getItem(key)) return; sessionStorage.setItem(key, "1"); } catch { /* storage blocked */ }
    void run(fromOAuth ? "rescan" : autoMode ?? "new");
  }, [connected, autoMode, run]);

  useEffect(() => { const h = () => void run("new"); window.addEventListener("vm-sync", h); return () => window.removeEventListener("vm-sync", h); }, [run]);

  // Keep the open dashboard live: sync every 10 minutes, refresh data every 2 minutes.
  useEffect(() => {
    if (!connected) return;
    const sync = setInterval(() => { if (document.visibilityState === "visible") void run("new", true); }, EVERY_MS);
    const refresh = setInterval(() => { if (document.visibilityState === "visible" && !busy.current) router.refresh(); }, 120_000);
    return () => { clearInterval(sync); clearInterval(refresh); };
  }, [connected, run, router]);

  const running = state === "running";
  const Icon = running ? Loader2 : state === "done" ? CheckCircle2 : state === "failed" ? AlertCircle : RefreshCw;
  return (
    <section className={"card sync " + state}>
      <Icon size={20} className={running ? "spin" : ""} aria-hidden />
      <div className="grow">
        <b>{running ? "Syncing your inboxes" : state === "failed" ? "Sync needs attention" : "Auto-sync every 10 minutes"}</b>
        <p aria-live="polite">{msg || (lastSynced ? "Last synced " + new Date(lastSynced).toLocaleString() : "Not synced yet.")}</p>
        {totals && <p className="muted">{totals.scanned} bank emails read · {totals.inserted} transactions added · {totals.skipped} already known{totals.errors ? ` · ${totals.errors} errors` : ""}</p>}
      </div>
      {reauth || !connected ? <a className="btn" href="/api/oauth/google">{connected ? "Reconnect Gmail" : "Connect Gmail"}</a> : (
        <div className="btns">
          <button className="btn" onClick={() => run("new")} disabled={running}>{running ? "Syncing…" : "Sync now"}</button>
          <button className="btn ghost" onClick={() => run("rescan")} disabled={running} title="Re-read every bank email with the latest rules. Transactions you confirmed or ignored are kept.">Rescan</button>
        </div>
      )}
    </section>
  );
}
