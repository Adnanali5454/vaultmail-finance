import type { SupabaseClient } from "@supabase/supabase-js";

const DOMAIN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
export const validDomain = (d: string) => DOMAIN.test(d.toLowerCase()) && d.length <= 80;

/** Sender domains the owner approved in Settings (stored comma-separated in user_settings.extra_senders). */
export async function loadExtraSenders(db: SupabaseClient, wsId: string): Promise<string[]> {
  const { data, error } = await db.from("user_settings").select("extra_senders").eq("workspace_id", wsId).maybeSingle();
  if (error || !data?.extra_senders) return [];
  return String(data.extra_senders).split(",").map((s) => s.trim().toLowerCase()).filter(validDomain);
}
export async function saveExtraSenders(db: SupabaseClient, wsId: string, list: string[]) {
  return db.from("user_settings").upsert({ workspace_id: wsId, extra_senders: [...new Set(list)].join(","), updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
}
