import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { CATEGORIES } from "@/lib/categorize";

const Patch = z.object({
  status: z.enum(["confirmed", "ignored", "pending_review"]).optional(),
  category: z.enum(CATEGORIES).optional(),
  // Re-tag every transaction from this merchant and remember the choice for future ones.
  applyToMerchant: z.boolean().optional(),
}).refine((v) => v.status || v.category, "No valid changes");

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const parsed = Patch.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "No valid changes" }, { status: 400 });
  const { applyToMerchant, ...changes } = parsed.data;

  const { data, error } = await db.from("transactions").update(changes).eq("id", id).select("id,status,category,merchant,workspace_id").single();
  if (error || !data) return NextResponse.json({ error: "Could not update transaction" }, { status: 400 });

  let retagged = 1;
  if (changes.category && applyToMerchant && data.merchant) {
    const match = data.merchant.trim().toLowerCase();
    const { data: existing } = await db.from("category_rules").select("id").eq("workspace_id", data.workspace_id).eq("match_text", match).maybeSingle();
    if (existing) await db.from("category_rules").update({ category: changes.category }).eq("id", existing.id);
    else await db.from("category_rules").insert({ workspace_id: data.workspace_id, match_text: match, category: changes.category });
    const { data: moved } = await db.from("transactions").update({ category: changes.category }).eq("workspace_id", data.workspace_id).eq("merchant", data.merchant).select("id");
    retagged = moved?.length ?? 1;
  }
  return NextResponse.json({ transaction: { id: data.id, status: data.status, category: changes.category ?? data.category }, retagged });
}
