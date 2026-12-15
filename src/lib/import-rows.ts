import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ImportRow } from "@/lib/csv-import";
import { fxNote, toInr } from "@/lib/fx";
import { reconcileRows } from "@/lib/dedupe";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Insert statement/CSV rows as confirmed transactions in INR. Idempotent: re-importing adds nothing.
 * A 12-digit UPI reference uses the SAME fingerprint as the bank's email alert, so a payment seen in both is stored once.
 */
export type ImportResult = {
  imported: number; duplicates: number; total: number; matched: number; matchedDebit: number; liveOnly: number; liveOnlyDebit: number;
  addedDebit: number; addedCredit: number; debitTotal: number; creditTotal: number; from?: string; to?: string;
};

export async function insertImportRows(db: SupabaseClient, wsId: string, label: string, rows: ImportRow[], source = "import"): Promise<ImportResult> {
  type Rec = { workspace_id: string; merchant: string; description: string; amount: number; currency: string; kind: string; category: string; account_label: string; occurred_at: string; confidence: number; status: string; fingerprint: string; source: string };
  const seen = new Map<string, number>(); let records: Rec[] = [];
  for (const r of rows) {
    let amount = r.amount; let desc = `${source === "statement" ? "Statement" : "Imported"}: ${r.narration.slice(0, 110)}`;
    if (r.currency !== "INR") { const cv = await toInr(r.amount, r.currency, r.date); amount = cv.inr; desc += ` · ${fxNote(r.amount, r.currency, cv)}`; }
    const base = `${wsId}|import|${label}|${r.date.slice(0, 10)}|${r.kind}|${amount}|${r.narration.toLowerCase().replace(/\s+/g, " ").slice(0, 80)}`;
    const n = (seen.get(base) ?? 0) + 1; seen.set(base, n); // identical lines in one file are separate payments
    const fingerprint = r.ref && /^\d{12}$/.test(r.ref) ? sha(`${wsId}|ref|${r.ref}`) : sha(base + "#" + n);
    records.push({ workspace_id: wsId, merchant: r.merchant.slice(0, 80), description: desc, amount, currency: "INR", kind: r.kind, category: r.category, account_label: label, occurred_at: r.date, confidence: 0.95, status: "confirmed", fingerprint, source });
  }
  const sum = (k: string) => records.filter((r) => r.kind === k).reduce((t, r) => t + r.amount, 0);
  const total = records.length; const debitTotal = sum("debit"); const creditTotal = sum("credit");
  const times = records.map((r) => Date.parse(r.occurred_at));
  let matched = 0, matchedDebit = 0, liveOnly = 0, liveOnlyDebit = 0;

  if (source === "statement" && records.length) {
    // The statement is the audit: tally it against what live email alerts already captured for this bank.
    const bank = label.split(" ·")[0];
    const { data: existing } = await db.from("transactions").select("id,occurred_at,amount,kind,fingerprint").eq("workspace_id", wsId).eq("source", "email").ilike("account_label", `${bank}%`)
      .gte("occurred_at", new Date(Math.min(...times) - 1.5 * 864e5).toISOString()).lte("occurred_at", new Date(Math.max(...times) + 1.5 * 864e5).toISOString()).limit(3000);
    const r = reconcileRows(records, existing ?? []);
    records = r.keep; ({ matched, matchedDebit, liveOnly, liveOnlyDebit } = r);
  }

  let imported = 0; let addedDebit = 0; let addedCredit = 0;
  for (let i = 0; i < records.length; i += 200) {
    const chunk = records.slice(i, i + 200);
    const { data, error } = await db.from("transactions").upsert(chunk, { onConflict: "workspace_id,fingerprint", ignoreDuplicates: true }).select("fingerprint");
    if (error) throw new Error(`Import stopped after ${imported} rows (${error.message}).`);
    const added = new Set((data ?? []).map((d: { fingerprint: string }) => d.fingerprint));
    for (const c of chunk) if (added.has(c.fingerprint)) { imported++; if (c.kind === "debit") addedDebit += c.amount; else if (c.kind === "credit") addedCredit += c.amount; }
  }
  return {
    imported, duplicates: total - matched - imported, total, matched, matchedDebit, liveOnly, liveOnlyDebit, addedDebit, addedCredit, debitTotal, creditTotal,
    from: times.length ? new Date(Math.min(...times)).toISOString().slice(0, 10) : undefined, to: times.length ? new Date(Math.max(...times)).toISOString().slice(0, 10) : undefined,
  };
}
