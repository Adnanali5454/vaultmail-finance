import { NextResponse } from "next/server";
import { getCtx } from "@/lib/server-data";
import { loadAi, smartTag } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST() {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ai = await loadAi(c.db, c.wsId);
  if (!ai) return NextResponse.json({ error: "Add your Claude API key in Settings first." }, { status: 400 });
  try { return NextResponse.json({ ok: true, ...(await smartTag(c.db, c.wsId, ai)) }); }
  catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Smart tagging failed" }, { status: 502 }); }
}
