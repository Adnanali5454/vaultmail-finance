import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const STATUSES = ["pending_review", "confirmed", "ignored", "duplicate"];

export async function GET(req: NextRequest) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const status = req.nextUrl.searchParams.get("status") || "confirmed";
  if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const { data, error } = await db.from("transactions")
    .select("id,merchant,description,amount,currency,kind,category,occurred_at,confidence,status,is_recurring,account_label")
    .eq("status", status).order("occurred_at", { ascending: false }).limit(250);
  if (error) return NextResponse.json({ error: "Could not load transactions" }, { status: 500 });
  return NextResponse.json({ transactions: data ?? [] });
}
