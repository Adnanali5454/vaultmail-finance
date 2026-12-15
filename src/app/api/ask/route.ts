import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCtx, loadRows } from "@/lib/server-data";
import { askAgent, loadAi } from "@/lib/ai";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({ question: z.string().trim().min(2).max(600), history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(12).default([]) });

export async function POST(req: NextRequest) {
  const c = await getCtx();
  if (!c?.wsId) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ask a question (2–600 characters)." }, { status: 400 });
  const ai = await loadAi(c.db, c.wsId);
  if (!ai) return NextResponse.json({ error: "Add your Claude API key in Settings first.", code: "no_key" }, { status: 400 });
  try {
    const rows = await loadRows(c.db, c.wsId);
    return NextResponse.json(await askAgent(ai, rows, parsed.data.question, parsed.data.history));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The question failed." }, { status: 502 });
  }
}
