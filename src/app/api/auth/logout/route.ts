import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(req: NextRequest) {
  const db = await createClient();
  await db.auth.signOut();
  return NextResponse.redirect(new URL("/login", req.url), 303);
}
