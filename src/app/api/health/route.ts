import { NextResponse } from "next/server";
import { adminDb } from "@/lib/supabase/admin";
import { findBrowser } from "@/lib/smartstatement";

export const dynamic = "force-dynamic";

export async function GET() {
  const need = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "APP_URL", "TOKEN_ENCRYPTION_KEY", "CRON_SECRET"];
  const optional = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
  const missing = need.filter((k) => !process.env[k]);
  // The daily cron depends on the service-role key actually being able to read the tables.
  let serviceRole: string = "unchecked";
  if (!missing.includes("SUPABASE_SERVICE_ROLE_KEY") && !missing.includes("NEXT_PUBLIC_SUPABASE_URL")) {
    try {
      const { error } = await adminDb().from("email_accounts").select("id", { head: true, count: "exact" });
      serviceRole = error ? `error ${error.code ?? ""} ${error.message}`.trim().slice(0, 160) : "ok";
    } catch (e) { serviceRole = "error " + (e instanceof Error ? e.message : "unknown").slice(0, 120); }
  }
  const ok = missing.length === 0 && serviceRole === "ok";
  return NextResponse.json(
    { ok, app: "vaultmail-finance", missing, serviceRole, gmailConfigured: optional.every((k) => process.env[k]), statementBrowser: !!findBrowser() },
    { status: ok ? 200 : 503 },
  );
}
