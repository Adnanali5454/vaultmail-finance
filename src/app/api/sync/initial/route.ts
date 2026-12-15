import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runAccountsSync, type SyncMode } from "@/lib/gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Signed-in user syncs ALL their connected inboxes. Body: { mode?: "new" | "rescan" }. hasMore => call again. */
export async function POST(req: NextRequest) {
  const auth = await createClient();
  const { data: { user } } = await auth.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again before syncing." }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const mode: SyncMode = body?.mode === "rescan" ? "rescan" : "new";

  const { data: workspace } = await auth.from("workspaces").select("id").eq("owner_id", user.id).eq("kind", "personal").maybeSingle();
  if (!workspace) return NextResponse.json({ error: "Personal workspace not found." }, { status: 404 });

  // The user owns every row involved (RLS allows it), so no service-role key is needed here.
  const { data: accounts, error } = await auth.from("email_accounts").select("*")
    .eq("workspace_id", workspace.id).eq("provider", "google").in("status", ["connected", "needs_reauth"]).order("created_at");
  if (error) {
    console.error("Could not read email accounts:", error.code, error.message);
    return NextResponse.json({ error: `Could not read your Gmail connections (${error.code ?? "db error"}: ${error.message}).` }, { status: 500 });
  }
  if (!accounts?.length) return NextResponse.json({ error: "No Gmail account is connected yet. Use Connect Gmail below." }, { status: 404 });

  const result = await runAccountsSync(auth, accounts, mode, 40_000);
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
