import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "@/lib/server-data";
import { discoverSenders } from "@/lib/gmail";
import { loadExtraSenders, saveExtraSenders, validDomain } from "@/lib/extra-senders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const SQL_HINT = "Run supabase/migrations/20261110_user_settings.sql (re-run is safe), then try again.";

/** GET: scan connected inboxes for bank-like senders not yet allowed. POST {domain}: allow one. DELETE {domain}: remove one. */
export async function GET() {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { data: accounts } = await c.db.from("email_accounts").select("*").eq("workspace_id", c.wsId).eq("provider", "google").eq("status", "connected");
  const extra = await loadExtraSenders(c.db, c.wsId);
  const candidates = await discoverSenders(c.db, accounts ?? [], extra);
  return NextResponse.json({ allowed: extra, candidates, accounts: (accounts ?? []).map((a) => a.email_address) });
}

export async function POST(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ domain: z.string().trim().toLowerCase() }).safeParse(await req.json().catch(() => null));
  if (!p.success || !validDomain(p.data.domain)) return NextResponse.json({ error: "Enter a sender domain like kotak.bank.in" }, { status: 400 });
  const { error } = await saveExtraSenders(c.db, c.wsId, [...(await loadExtraSenders(c.db, c.wsId)), p.data.domain]);
  if (error) return NextResponse.json({ error: SQL_HINT }, { status: 503 });
  // Re-walk the last year so mail from the newly allowed sender is picked up on the next run.
  await c.db.from("email_accounts").update({ sync_state: "idle" }).eq("workspace_id", c.wsId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ domain: z.string().trim().toLowerCase() }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  await saveExtraSenders(c.db, c.wsId, (await loadExtraSenders(c.db, c.wsId)).filter((d) => d !== p.data.domain));
  return NextResponse.json({ ok: true });
}
