import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { adminDb } from "@/lib/supabase/admin";
import { runAccountsSync } from "@/lib/gmail";
import { sendDueSummaries } from "@/lib/notify";
import { sendSmartAlerts } from "@/lib/smart-alerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from("Bearer " + secret);
  return given.length === want.length && timingSafeEqual(given, want);
}

/** Every 10 minutes (GitHub Actions; Vercel Cron once a day as a fallback): sync all inboxes, then send due summaries. */
export async function GET(req: NextRequest) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = adminDb();
  const { data: accounts, error } = await db.from("email_accounts").select("*").eq("provider", "google").eq("status", "connected");
  if (error) { console.error("Cron could not list accounts (check SUPABASE_SERVICE_ROLE_KEY and table grants):", error.code, error.message); return NextResponse.json({ error: "Could not list accounts" }, { status: 500 }); }
  const result = await runAccountsSync(db, accounts ?? [], "new", 40_000);
  const summaries = await sendDueSummaries(db).catch((e) => { console.error("Summaries failed", e instanceof Error ? e.message : e); return { sent: 0 }; });
  const smart = await sendSmartAlerts(db).catch((e) => { console.error("Smart alerts failed", e instanceof Error ? e.message : e); return { sent: 0 }; });
  return NextResponse.json({ ok: true, smartAlerts: smart.sent, accounts: accounts?.length ?? 0, scanned: result.scanned, inserted: result.inserted, errors: result.errors, failures: result.error ?? null, summariesSent: summaries.sent });
}
