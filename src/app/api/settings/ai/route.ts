import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "@/lib/server-data";
import { encryptSecret } from "@/lib/crypto";
import { MODELS, validateKey } from "@/lib/ai";

export const dynamic = "force-dynamic";
const SQL_HINT = "Run supabase/migrations/20261110_user_settings.sql in the Supabase SQL editor, then try again.";
const modelEnum = z.enum(MODELS.map((m) => m.id) as [string, ...string[]]);
const missing = (e: { code?: string; message?: string }) => ["42P01", "42703", "PGRST205", "PGRST204"].includes(e.code ?? "") || /user_settings|anthropic_key_enc|ai_model/.test(e.message ?? "");

/** Save + verify the Claude API key (stored AES-256-GCM encrypted, never returned to the browser). */
export async function POST(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ apiKey: z.string().trim().regex(/^sk-ant-[A-Za-z0-9_\-]{20,}$/, "That does not look like an Anthropic API key (it starts with sk-ant-)"), model: modelEnum.optional() }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: p.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  try { await validateKey(p.data.apiKey); } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Key check failed" }, { status: 400 }); }
  const { error } = await c.db.from("user_settings").upsert({ workspace_id: c.wsId, anthropic_key_enc: encryptSecret(p.data.apiKey), ai_model: p.data.model ?? MODELS[0].id, updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
  if (error) return NextResponse.json({ error: missing(error) ? SQL_HINT : "Could not save the key" }, { status: missing(error) ? 503 : 500 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ model: modelEnum }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid model" }, { status: 400 });
  const { error } = await c.db.from("user_settings").update({ ai_model: p.data.model }).eq("workspace_id", c.wsId);
  return error ? NextResponse.json({ error: "Could not save" }, { status: 500 }) : NextResponse.json({ ok: true });
}

export async function DELETE() {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { error } = await c.db.from("user_settings").update({ anthropic_key_enc: null }).eq("workspace_id", c.wsId);
  return error ? NextResponse.json({ error: "Could not remove the key" }, { status: 500 }) : NextResponse.json({ ok: true });
}
