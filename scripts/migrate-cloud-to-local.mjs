#!/usr/bin/env node
// One-time: copy your data from the Supabase CLOUD project into the local self-hosted database, so nothing stays on a third party.
// Usage: CLOUD_URL=https://xxxx.supabase.co CLOUD_SERVICE_KEY=... node scripts/migrate-cloud-to-local.mjs --email you@example.com
// (run scripts/create-owner.mjs first; the cloud owner id is remapped to the local owner). Safe to re-run: rows are upserted by id.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const email = process.argv[process.argv.indexOf("--email") + 1];
if (!process.env.CLOUD_URL || !process.env.CLOUD_SERVICE_KEY || !email) { console.error("Set CLOUD_URL and CLOUD_SERVICE_KEY and pass --email <local owner email>."); process.exit(1); }
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const cloud = createClient(process.env.CLOUD_URL, process.env.CLOUD_SERVICE_KEY, opts);
const local = createClient(env.SUPABASE_INTERNAL_URL, env.SUPABASE_SERVICE_ROLE_KEY, opts);

const { data: users } = await local.auth.admin.listUsers({ perPage: 200 });
const owner = users.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
if (!owner) { console.error("Local owner not found. Run scripts/create-owner.mjs first."); process.exit(1); }

async function all(table) { const out = []; for (let from = 0; ; from += 1000) { const { data, error } = await cloud.from(table).select("*").range(from, from + 999); if (error) throw new Error(`${table}: ${error.message}`); out.push(...data); if (data.length < 1000) return out; } }
async function put(table, rows) { for (let i = 0; i < rows.length; i += 300) { const { error } = await local.from(table).upsert(rows.slice(i, i + 300), { onConflict: "id" }); if (error) throw new Error(`${table}: ${error.message}`); } console.log(`  ${table}: ${rows.length} rows`); }

console.log("Copying from cloud to local…");
// A fresh local install may already hold an empty workspace for the owner; drop it so the cloud workspace id (which every row points at) wins.
await local.from("workspaces").delete().eq("owner_id", owner.id);
await put("workspaces", (await all("workspaces")).map((w) => ({ ...w, owner_id: owner.id })));
for (const t of ["email_accounts", "email_messages", "transactions", "category_rules", "recurring_items"]) await put(t, await all(t));
try { const rows = await all("user_settings"); await local.from("user_settings").upsert(rows, { onConflict: "workspace_id" }); console.log(`  user_settings: ${rows.length} rows`); } catch (e) { console.log("  user_settings: skipped (" + e.message + ")"); }
console.log("Done. Encrypted tokens/keys keep working ONLY if TOKEN_ENCRYPTION_KEY here equals the one used on Vercel; otherwise reconnect Gmail and re-enter keys/passwords.");
