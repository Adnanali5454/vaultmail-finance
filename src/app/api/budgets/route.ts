import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCtx } from "@/lib/server-data";

export const dynamic = "force-dynamic";
const body = z.object({ category: z.string().trim().min(1).max(60), amount: z.number().positive().max(1e8) });

/** Create/update one category budget. */
export async function PUT(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Enter a category and a positive amount" }, { status: 400 });
  const { error } = await c.db.from("budgets").upsert({ workspace_id: c.wsId, category: p.data.category, monthly_amount: p.data.amount, updated_at: new Date().toISOString() });
  if (error) { console.error("budgets upsert", error.code, error.message); return NextResponse.json({ error: "Could not save the budget" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const p = z.object({ category: z.string().min(1) }).safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { error } = await c.db.from("budgets").delete().eq("workspace_id", c.wsId).eq("category", p.data.category);
  if (error) { console.error("budgets delete", error.code, error.message); return NextResponse.json({ error: "Could not remove the budget" }, { status: 500 }); }
  return NextResponse.json({ ok: true });
}
