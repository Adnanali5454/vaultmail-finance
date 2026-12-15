import { redirect } from "next/navigation";
import { getCtx } from "@/lib/server-data";
import Sidebar from "../_components/sidebar";
import SyncPanel from "../_components/sync-panel";
import CommandPalette from "../_components/command-palette";

export const dynamic = "force-dynamic";

type Account = { id: string; provider: string; status: string; last_synced_at: string | null; sync_state?: string; sync_error?: string | null };

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const c = await getCtx();
  if (!c) redirect("/login");
  let accounts: Account[] = []; let stale = 0; let txCount = 0;
  if (c.wsId) {
    // Sync-state columns may be missing if a migration is pending, so fall back to the base columns.
    const full = await c.db.from("email_accounts").select("id,provider,status,last_synced_at,sync_state,sync_error").eq("workspace_id", c.wsId);
    accounts = (full.error ? (await c.db.from("email_accounts").select("id,provider,status,last_synced_at").eq("workspace_id", c.wsId)).data : full.data) ?? [];
    const [s, t] = await Promise.all([
      c.db.from("email_messages").select("id", { count: "exact", head: true }).not("parse_status", "like", "%_v3"),
      c.db.from("transactions").select("id", { count: "exact", head: true }).eq("workspace_id", c.wsId),
    ]);
    stale = s.count ?? 0; txCount = t.count ?? 0;
  }
  const google = accounts.filter((a) => a.provider === "google");
  const connected = google.some((a) => a.status === "connected");
  const hours = Math.min(...google.map((a) => (a.last_synced_at ? (Date.now() - Date.parse(a.last_synced_at)) / 36e5 : Infinity)), Infinity);
  const autoMode = !connected ? null : txCount === 0 || stale > 0 ? "rescan" : hours > 12 ? "new" : null;
  const failed = google.find((a) => a.sync_state === "failed");
  const lastSynced = google.map((a) => a.last_synced_at).filter(Boolean).sort().pop() ?? null;
  return (
    <div className="app">
      <CommandPalette />
      <Sidebar email={c.user.email ?? "you"} />
      <main className="content">
        <SyncPanel connected={connected} needsReauth={google.some((a) => a.status === "needs_reauth")} autoMode={autoMode} lastSynced={lastSynced} lastError={failed ? failed.sync_error ?? "Last sync failed." : null} />
        {children}
      </main>
    </div>
  );
}
