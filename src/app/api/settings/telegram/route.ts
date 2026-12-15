import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { encryptSecret } from "@/lib/crypto";
import { loadSettings, sendSummaryNow, tgCall, tgSend } from "@/lib/notify";

export const dynamic = "force-dynamic";

const SETUP_SQL_HINT = "Run supabase/migrations/20261110_user_settings.sql in the Supabase SQL editor, then try again.";
const missingTable = (e: { code?: string; message?: string }) => e.code === "42P01" || e.code === "PGRST205" || /user_settings/.test(e.message ?? "");

async function ctx() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  const { data: ws } = await db.from("workspaces").select("id").eq("owner_id", user.id).eq("kind", "personal").maybeSingle();
  if (!ws) return { error: NextResponse.json({ error: "Workspace not found" }, { status: 404 }) } as const;
  return { db, ws } as const;
}

/** Connect Telegram: paste the bot token from @BotFather; the chat id is discovered from your /start message. */
export async function POST(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const parsed = z.object({ botToken: z.string().trim().regex(/^\d{6,12}:[A-Za-z0-9_-]{30,}$/, "That does not look like a bot token"), chatId: z.string().trim().optional() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const { botToken } = parsed.data;
  try {
    const me = await tgCall(botToken, "getMe");
    let chatId = parsed.data.chatId;
    if (!chatId) {
      const updates = (await tgCall(botToken, "getUpdates", { limit: 20 })) as Array<{ message?: { chat?: { id: number; type: string } } }>;
      chatId = String([...updates].reverse().find((u) => u.message?.chat?.type === "private")?.message?.chat?.id ?? "");
    }
    if (!chatId) return NextResponse.json({ error: `Open @${me.username} in Telegram, press Start (or send "hi"), then press Connect again.` }, { status: 400 });
    const { error } = await c.db.from("user_settings").upsert({ workspace_id: c.ws.id, telegram_bot_token_enc: encryptSecret(botToken), telegram_chat_id: chatId, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
    if (error) return NextResponse.json({ error: missingTable(error) ? SETUP_SQL_HINT : "Could not save settings", code: missingTable(error) ? "missing_table" : undefined }, { status: missingTable(error) ? 503 : 500 });
    await tgSend(botToken, chatId, "✅ <b>VaultMail connected.</b> You'll get an alert for every new bank/UPI transaction and a daily summary here.");
    return NextResponse.json({ ok: true, bot: me.username });
  } catch (e) {
    return NextResponse.json({ error: "Telegram rejected this: " + (e instanceof Error ? e.message : "unknown error") }, { status: 400 });
  }
}

/** Update preferences, or { action: "test_summary" } to send today's summary right now. */
export async function PATCH(req: NextRequest) {
  const c = await ctx(); if ("error" in c) return c.error;
  const body = z.object({
    daily_summary: z.boolean().optional(), instant_alerts: z.boolean().optional(), summary_hour: z.number().int().min(0).max(23).optional(), action: z.literal("test_summary").optional(),
  }).safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { action, ...prefs } = body.data;
  if (action === "test_summary") {
    const s = await loadSettings(c.db, c.ws.id);
    if (!s?.telegram_bot_token_enc || !s.telegram_chat_id) return NextResponse.json({ error: "Connect Telegram first." }, { status: 400 });
    try { await sendSummaryNow(c.db, s as typeof s & { telegram_bot_token_enc: string; telegram_chat_id: string }); return NextResponse.json({ ok: true }); }
    catch (e) { return NextResponse.json({ error: "Telegram rejected this: " + (e instanceof Error ? e.message : "unknown") }, { status: 400 }); }
  }
  if (!Object.keys(prefs).length) return NextResponse.json({ error: "No changes" }, { status: 400 });
  const { error } = await c.db.from("user_settings").update({ ...prefs, updated_at: new Date().toISOString() }).eq("workspace_id", c.ws.id);
  if (error) return NextResponse.json({ error: "Could not save settings" }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE() {
  const c = await ctx(); if ("error" in c) return c.error;
  const { error } = await c.db.from("user_settings").update({ telegram_bot_token_enc: null, telegram_chat_id: null }).eq("workspace_id", c.ws.id);
  if (error) return NextResponse.json({ error: "Could not disconnect" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
