#!/usr/bin/env node
// Creates (or resets) the single owner login and their personal workspace.
// Usage: node scripts/create-owner.mjs --email you@example.com [--password '...']   (random password printed once if omitted)
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const env = Object.fromEntries(readFileSync(".env.local", "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith("--") ? [...a, [v.slice(2), all[i + 1]]] : a), []));
if (!args.email) { console.error("Usage: node scripts/create-owner.mjs --email you@example.com [--password ...]"); process.exit(1); }
const base = env.SUPABASE_INTERNAL_URL, key = env.SUPABASE_SERVICE_ROLE_KEY;
const h = { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json" };
const password = args.password || randomBytes(15).toString("base64url");
if (password.length < 10) { console.error("Use a password of at least 10 characters."); process.exit(1); }

const list = await (await fetch(`${base}/auth/v1/admin/users?per_page=200`, { headers: h })).json();
const existing = (list.users || []).find((u) => u.email?.toLowerCase() === args.email.toLowerCase());
const res = existing
  ? await fetch(`${base}/auth/v1/admin/users/${existing.id}`, { method: "PUT", headers: h, body: JSON.stringify({ password, email_confirm: true }) })
  : await fetch(`${base}/auth/v1/admin/users`, { method: "POST", headers: h, body: JSON.stringify({ email: args.email, password, email_confirm: true }) });
const user = await res.json();
if (!res.ok) { console.error("Could not create the owner:", JSON.stringify(user)); process.exit(1); }

const ws = await fetch(`${base}/rest/v1/workspaces?owner_id=eq.${user.id}&kind=eq.personal&select=id`, { headers: h }).then((r) => r.json());
if (!ws.length) await fetch(`${base}/rest/v1/workspaces`, { method: "POST", headers: { ...h, Prefer: "return=minimal" }, body: JSON.stringify({ owner_id: user.id, name: "Personal", kind: "personal", currency: "INR" }) });
console.log(`\nOwner ${existing ? "updated" : "created"}: ${args.email}`);
if (!args.password) console.log(`Password (shown once, save it in your password manager): ${password}`);
