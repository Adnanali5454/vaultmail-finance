import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "@/lib/server-data";
import { removePassword, savePassword } from "@/lib/statement-passwords";

export const dynamic = "force-dynamic";
const SQL_HINT = "Run supabase/migrations/20261110_user_settings.sql in the Supabase SQL editor, then try again.";
const missing = (e: { code?: string; message?: string }) => ["42P01", "42703", "PGRST205", "PGRST204"].includes(e.code ?? "") || /user_settings|statement_passwords_enc/.test(e.message ?? "");

/** Save a statement-PDF password for a bank (AES-256-GCM encrypted server-side; never returned to the browser). */
export async function POST(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ bank: z.string().trim().min(2).max(40), password: z.string().min(1).max(100) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Enter the bank name and the PDF password." }, { status: 400 });
  const { error } = await savePassword(c.db, c.wsId, p.data.bank, p.data.password);
  if (error) return NextResponse.json({ error: missing(error) ? SQL_HINT : "Could not save the password" }, { status: missing(error) ? 503 : 500 });
  // Make the next 15-minute run re-walk the last year, so statements that were waiting for this password get imported.
  await c.db.from("email_accounts").update({ sync_state: "idle" }).eq("workspace_id", c.wsId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ bank: z.string().trim().min(1).max(40) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { error } = await removePassword(c.db, c.wsId, p.data.bank);
  return error ? NextResponse.json({ error: "Could not remove" }, { status: 500 }) : NextResponse.json({ ok: true });
}
