import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const Body = z.object({
  action: z.enum(["confirm_high_confidence", "confirm_all_pending", "ignore_statements"]),
  threshold: z.number().min(0).max(1).default(0.6),
});

/** Bulk review actions, scoped to the caller's own workspace by RLS. Only ever touches pending_review rows. */
export async function POST(req: NextRequest) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const { action, threshold } = parsed.data;

  let q = db.from("transactions").update({ status: action === "ignore_statements" ? "ignored" : "confirmed" }).eq("status", "pending_review");
  if (action === "confirm_high_confidence") q = q.gte("confidence", threshold).neq("kind", "unknown");
  if (action === "confirm_all_pending") q = q.neq("kind", "unknown");
  if (action === "ignore_statements") q = q.eq("category", "Statement");
  const { data, error } = await q.select("id");
  if (error) return NextResponse.json({ error: "Bulk update failed" }, { status: 400 });
  return NextResponse.json({ updated: data?.length ?? 0 });
}
