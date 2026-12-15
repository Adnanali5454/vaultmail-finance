import { redirect } from "next/navigation";
import { getCtx } from "@/lib/server-data";
import { loadSettings } from "@/lib/notify";
import { loadAi, DEFAULT_MODEL } from "@/lib/ai";
import AccountsCard from "../../_components/accounts-card";
import TelegramCard, { type TelegramState } from "../../_components/telegram-card";
import AiCard from "../../_components/ai-card";
import SendersCard from "../../_components/senders-card";
import { loadExtraSenders } from "@/lib/extra-senders";
import StatementPasswordsCard from "../../_components/statement-passwords-card";
import { loadPasswordMap } from "@/lib/statement-passwords";

export default async function Settings() {
  const c = await getCtx();
  if (!c) redirect("/login");
  const { data: accounts } = c.wsId ? await c.db.from("email_accounts").select("id,provider,email_address,status,last_synced_at,sync_state,sync_error").eq("workspace_id", c.wsId).order("created_at") : { data: [] };
  let tg: TelegramState = { connected: false, daily_summary: true, instant_alerts: true, summary_hour: 21, tableMissing: false };
  let ai = { connected: false, model: DEFAULT_MODEL };
  let pwBanks: string[] = []; let extra: string[] = [];
  if (c.wsId) {
    const st = await loadSettings(c.db, c.wsId);
    if (st) tg = { connected: !!(st.telegram_bot_token_enc && st.telegram_chat_id), daily_summary: st.daily_summary, instant_alerts: st.instant_alerts, summary_hour: st.summary_hour, tableMissing: false };
    else tg.tableMissing = !!(await c.db.from("user_settings").select("workspace_id", { head: true, count: "exact" })).error;
    pwBanks = Object.keys(await loadPasswordMap(c.db, c.wsId)); extra = await loadExtraSenders(c.db, c.wsId);
    const k = await loadAi(c.db, c.wsId); if (k) ai = { connected: true, model: k.model };
  }
  return (
    <>
      <div className="page-head"><div><h1 className="title">Settings</h1><p className="subtitle">Connect inboxes, your Claude key and Telegram.</p></div></div>
      <AccountsCard accounts={(accounts ?? []).map((a) => ({ id: a.id, email_address: a.email_address, status: a.status, last_synced_at: a.last_synced_at, sync_error: a.sync_state === "failed" ? a.sync_error : null }))} />
      <SendersCard allowed={extra} />
      <StatementPasswordsCard banks={pwBanks} />
      <div className="g2e"><AiCard initial={ai} /><TelegramCard initial={tg} /></div>
    </>
  );
}
