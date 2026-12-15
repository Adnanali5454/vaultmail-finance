import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { inrRate } from "@/lib/fx";
import type { Tx } from "@/lib/analytics";

/** Signed-in user + personal workspace, resolved once per request. */
export const getCtx = cache(async () => {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return null;
  const { data: ws } = await db.from("workspaces").select("id").eq("owner_id", user.id).eq("kind", "personal").maybeSingle();
  return { db, user, wsId: ws?.id as string | undefined };
});

const COLS = "id,merchant,description,amount,currency,kind,category,occurred_at,status,confidence,account_label,source";

/** All transactions for the workspace in INR (legacy non-INR rows are converted at today's rate). */
export async function loadRows(db: Awaited<ReturnType<typeof createClient>>, wsId: string, limit = 5000): Promise<Tx[]> {
  const { data } = await db.from("transactions").select(COLS).eq("workspace_id", wsId).order("occurred_at", { ascending: false }).limit(limit);
  const rows = (data ?? []) as Tx[];
  const foreign = [...new Set(rows.map((r) => r.currency).filter((c) => c !== "INR"))];
  if (!foreign.length) return rows;
  const rates = new Map<string, number>();
  for (const c of foreign) rates.set(c, (await inrRate(c, new Date().toISOString())).rate);
  return rows.map((r) => (r.currency === "INR" ? r : { ...r, amount: Number(r.amount) * (rates.get(r.currency) ?? 1), currency: "INR" }));
}
