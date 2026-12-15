import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

/** Disconnect one inbox. Its stored tokens and fetched messages are deleted; extracted transactions are kept. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const { data, error } = await db.from("email_accounts").delete().eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Could not disconnect this inbox" }, { status: 400 });
  if (!data?.length) return NextResponse.json({ error: "Inbox not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
