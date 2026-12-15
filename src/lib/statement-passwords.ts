import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@/lib/crypto";

type Db = SupabaseClient;
/** Statement PDF passwords, stored as one AES-256-GCM encrypted JSON blob { "<bank>": "<password>" }. Never sent to the browser. */
export async function loadPasswordMap(db: Db, workspaceId: string): Promise<Record<string, string>> {
  const { data, error } = await db.from("user_settings").select("statement_passwords_enc").eq("workspace_id", workspaceId).maybeSingle();
  if (error || !data?.statement_passwords_enc) return {};
  try { return JSON.parse(decryptSecret(data.statement_passwords_enc)); } catch { return {}; }
}

export { passwordsFor } from "@/lib/password-match";

export async function savePassword(db: Db, workspaceId: string, bank: string, password: string) {
  const map = await loadPasswordMap(db, workspaceId);
  map[bank.trim()] = password;
  return db.from("user_settings").upsert({ workspace_id: workspaceId, statement_passwords_enc: encryptSecret(JSON.stringify(map)), updated_at: new Date().toISOString() }, { onConflict: "workspace_id" });
}

export async function removePassword(db: Db, workspaceId: string, bank: string) {
  const map = await loadPasswordMap(db, workspaceId);
  delete map[bank];
  return db.from("user_settings").update({ statement_passwords_enc: Object.keys(map).length ? encryptSecret(JSON.stringify(map)) : null }).eq("workspace_id", workspaceId);
}
