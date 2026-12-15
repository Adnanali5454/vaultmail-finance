import { SYNC_FROM, STMT_V, mailQuery } from "@/lib/sync-window";
import { fetchSmartStatementPdf, statementLinkFromHtml } from "@/lib/smartstatement";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { htmlToText } from "@/lib/email-text";
import { extractTransaction, PARSER_VERSION } from "@/lib/transaction-parser";
import { gmailFromClause, senderInfo } from "@/lib/senders";
import { loadExtraSenders } from "@/lib/extra-senders";
import type { Rule } from "@/lib/categorize";
import { notifyNewTransactions, type NewTx } from "@/lib/notify";
import { fxNote, toInr } from "@/lib/fx";
import { extractFromText, loadAi, smartTag } from "@/lib/ai";
import { parseBankStatementText, pdfToText, PdfPasswordError } from "@/lib/pdf-statement";
import { loadPasswordMap, passwordsFor } from "@/lib/statement-passwords";
import { insertImportRows } from "@/lib/import-rows";
import { merchantFromNarration, type ImportRow } from "@/lib/csv-import";
import { categorise } from "@/lib/categorize";
import { classifyCardCredit } from "@/lib/dedupe";

// Only mail from banks / card issuers / UPI apps. Everything else in the inbox is never fetched.
export { SYNC_FROM, STMT_V, mailQuery };

export type SyncMode = "new" | "rescan";
export type SyncStats = { scanned: number; inserted: number; skipped: number; errors: number; hasMore: boolean; newTx: NewTx[] };

export class GmailError extends Error {
  constructor(message: string, public status: number, public reauth = false, public retryable = false) { super(message); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Db = SupabaseClient;
export type Account = {
  id: string; workspace_id: string; email_address?: string; access_token_enc: string | null; refresh_token_enc: string | null;
  token_expires_at: string | null; sync_state?: string | null; last_synced_at?: string | null;
};

async function describe(res: Response, what: string): Promise<GmailError> {
  let reason = "";
  try {
    const j = await res.json();
    reason = j?.error?.message || j?.error_description || (typeof j?.error === "string" ? j.error : "");
    if (j?.error === "invalid_grant") return new GmailError("Google access was revoked or expired. Reconnect Gmail.", res.status, true);
  } catch { /* body not JSON */ }
  // Quota / rate limits are temporary: back off and retry, never treat them as an auth failure.
  if (res.status === 429 || (res.status === 403 && /quota|rate ?limit|too many|userRateLimitExceeded/i.test(reason)) || res.status >= 500) {
    return new GmailError(`${what}: Gmail is rate-limiting requests (HTTP ${res.status}). It will resume automatically on the next run.`, res.status, false, true);
  }
  const hint =
    res.status === 403 && /has not been used|disabled|accessNotConfigured/i.test(reason) ? " Enable the Gmail API in your Google Cloud project." :
    res.status === 403 ? " Check that the gmail.readonly scope was granted and this account is a test user." :
    res.status === 401 ? " Reconnect Gmail." : "";
  return new GmailError(`${what} (HTTP ${res.status}${reason ? ": " + reason.slice(0, 200) : ""}).${hint}`, res.status, res.status === 401);
}

export async function getAccessToken(db: Db, account: Account): Promise<string> {
  if (!account.access_token_enc && !account.refresh_token_enc) throw new GmailError("No Gmail token stored. Reconnect Gmail.", 401, true);
  if (account.access_token_enc && account.token_expires_at && Date.parse(account.token_expires_at) > Date.now() + 60_000) {
    return decryptSecret(account.access_token_enc);
  }
  if (!account.refresh_token_enc) throw new GmailError("Gmail session expired and no refresh token is stored. Reconnect Gmail.", 401, true);
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: decryptSecret(account.refresh_token_enc),
      grant_type: "refresh_token",
    }),
    cache: "no-store",
  });
  if (!res.ok) throw await describe(res, "Google token refresh failed");
  const token = await res.json();
  await db.from("email_accounts").update({
    access_token_enc: encryptSecret(token.access_token),
    token_expires_at: new Date(Date.now() + Number(token.expires_in || 3600) * 1000).toISOString(),
  }).eq("id", account.id);
  return token.access_token as string;
}

async function gget(url: string | URL, access: string, what: string) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: "Bearer " + access }, cache: "no-store" });
    if (res.ok) return res.json();
    const err = await describe(res, what);
    if (err.retryable && attempt < 3) { await sleep(1500 * 2 ** attempt + Math.random() * 500); continue; }
    throw err;
  }
}

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
type Part = { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string; size?: number }; parts?: Part[] };
type Ctx = { pw: Record<string, string>; ai: { key: string; model: string } | null; extra: string[] };
const isPdfPart = (p: Part) => !!p.body?.attachmentId && (p.body.size ?? 0) < 20_000_000 && (/pdf/i.test(p.mimeType ?? "") || /\.pdf\b/i.test(p.filename ?? ""));
const pdfParts = (p: Part | undefined, out: Part[] = []): Part[] => { if (p && isPdfPart(p)) out.push(p); for (const c of p?.parts ?? []) pdfParts(c, out); return out; };
/** Compact MIME outline (no content) recorded when a statement mail has no readable PDF, so the cause is visible. */
const outline = (p: Part | undefined, out: string[] = []): string[] => { if (p) out.push(`${p.mimeType ?? "?"}|${p.filename ?? ""}|${p.body?.size ?? 0}|${p.body?.attachmentId ? "att" : "inline"}`); for (const c of p?.parts ?? []) outline(c, out); return out.slice(0, 20); };
type Msg = { id: string; threadId?: string; snippet?: string; internalDate?: string; payload?: Part & { headers?: Array<{ name: string; value: string }> } };

function collect(part: Part | undefined, out: { plain: string[]; html: string[] }) {
  if (!part) return;
  if (part.mimeType === "text/plain" && part.body?.data) out.plain.push(b64(part.body.data).toString("utf8"));
  else if (part.mimeType === "text/html" && part.body?.data) out.html.push(b64(part.body.data).toString("utf8"));
  for (const child of part.parts ?? []) collect(child, out);
}

function bodyOf(msg: Msg): string {
  const parts = { plain: [] as string[], html: [] as string[] };
  collect(msg.payload, parts);
  const plain = parts.plain.join("\n");
  const html = parts.html.map(htmlToText).join("\n");
  return html.length > plain.length ? html : plain; // bank alerts are usually HTML-only
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const status = (kind: "parsed" | "ignored") => (kind === "parsed" ? "parsed_v" : "no_transaction_v") + PARSER_VERSION;

export async function syncAccount(db: Db, account: Account, opts: { mode: SyncMode; budgetMs: number }): Promise<SyncStats> {
  const started = Date.now();
  const stats: SyncStats = { scanned: 0, inserted: 0, skipped: 0, errors: 0, hasMore: false, newTx: [] };
  const access = await getAccessToken(db, account);

  const { data: rulesData } = await db.from("category_rules").select("match_text,category").eq("workspace_id", account.workspace_id);
  const rules = (rulesData ?? []) as Rule[];
  const pw = await loadPasswordMap(db, account.workspace_id);
  const ctx: Ctx = { pw, ai: Object.keys(pw).length ? await loadAi(db, account.workspace_id) : null, extra: await loadExtraSenders(db, account.workspace_id) };

  // Backfill (first run / rescan) walks everything since SYNC_FROM; once complete, runs only look at recent mail.
  const backfilled = account.sync_state === "complete" && opts.mode === "new";
  const query = mailQuery(backfilled ? 10 : null, ctx.extra);

  if (opts.mode === "rescan") {
    // Earlier parser versions captured marketing mail. Drop their *unreviewed* rows; reviewed rows are never touched.
    const { data: old } = await db.from("email_messages").select("id,parse_status").eq("email_account_id", account.id).not("parse_status", "like", "%_v" + PARSER_VERSION);
    const ids = (old ?? []).map((m) => m.id);
    for (let i = 0; i < ids.length; i += 100) await db.from("transactions").delete().eq("status", "pending_review").in("email_message_id", ids.slice(i, i + 100));
  }

  let pageToken: string | undefined;
  for (let page = 0; page < 40; page++) {
    if (Date.now() - started > opts.budgetMs) { stats.hasMore = true; break; }
    const url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
    url.searchParams.set("q", query);
    url.searchParams.set("maxResults", "100");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    let list: { messages?: Array<{ id: string }>; nextPageToken?: string };
    try { list = await gget(url, access, "Gmail could not list messages"); }
    catch (e) { if (e instanceof GmailError && e.retryable) { stats.hasMore = true; break; } throw e; }
    const ids: string[] = (list.messages ?? []).map((m: { id: string }) => m.id);
    pageToken = list.nextPageToken;

    const { data: known } = ids.length
      ? await db.from("email_messages").select("id,provider_message_id,parse_status,raw_metadata").eq("email_account_id", account.id).in("provider_message_id", ids)
      : { data: [] as Array<{ id: string; provider_message_id: string; parse_status: string; raw_metadata?: { statementPdf?: { status: string; v?: number } } | null }> };
    const knownMap = new Map((known ?? []).map((k) => [k.provider_message_id, k]));
    const todo = ids.filter((id) => {
      const k = knownMap.get(id);
      if (!k) return true;
      // A statement that was waiting for a password (or failed) is retried once a password exists.
      if (Object.keys(ctx.pw).length && ["no_password", "locked", "error", "no_browser"].includes(k.raw_metadata?.statementPdf?.status ?? "")) return true;
      if (opts.mode === "rescan" && k.raw_metadata?.statementPdf?.status === "link_failed") return true; // only when the user presses Rescan
      if (Object.keys(ctx.pw).length && ["no_pdf", "no_rows"].includes(k.raw_metadata?.statementPdf?.status ?? "") && k.raw_metadata?.statementPdf?.v !== STMT_V) return true;
      if (opts.mode === "rescan" && !k.parse_status.endsWith("_v" + PARSER_VERSION)) return true;
      stats.skipped++;
      return false;
    });

    for (let i = 0; i < todo.length; i += 3) {
      if (Date.now() - started > opts.budgetMs) { stats.hasMore = true; return stats; }
      await Promise.all(todo.slice(i, i + 3).map(async (id) => {
        try { await processMessage(db, account, access, id, knownMap.get(id)?.id, rules, stats, ctx); }
        catch (e) {
          if (e instanceof GmailError && e.retryable) { stats.hasMore = true; return; } // rate-limited: resume next run
          if (e instanceof GmailError && (e.status === 401 || e.status === 403)) throw e;
          stats.errors++; console.error("Message sync failed", id, e instanceof Error ? e.message : e);
        }
      }));
      if (stats.hasMore) return stats; // stop hammering Gmail once it pushes back
    }
    // Newest-first listing: a page with nothing new means everything older was already handled.
    if (backfilled && todo.length === 0) break;
    if (!pageToken) break;
    if (page === 39) stats.hasMore = true;
  }
  return stats;
}

/** Keep a statement PDF we could not open on this Mac (owner-only) so it can be checked with another tool. */
async function keepLockedPdf(messageId: string, data?: string) {
  if (!data) return;
  try {
    const { mkdir, writeFile } = await import("node:fs/promises"); const { homedir } = await import("node:os"); const { join } = await import("node:path");
    const dir = join(homedir(), "VaultMailStatements", "locked"); await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(join(dir, `${messageId}.pdf`), b64(data), { mode: 0o600 });
  } catch (e) { console.error("Could not keep locked PDF:", e instanceof Error ? e.message : e); }
}

/** Statement delivered as a link/in the body (no attachment): follow the bank's link to the PDF, else read the table from the text. */
async function importStatementBody(db: Db, account: Account, msg: Msg, subject: string, bank: string, ctx: Ctx, rules: Rule[]): Promise<StmtMeta> {
  const body = bodyOf(msg);
  const toRows = (x: Awaited<ReturnType<typeof extractFromText>>) => x.rows.map((r): ImportRow => { const merchant = merchantFromNarration(r.description); return { date: new Date(`${r.date}T12:00:00+05:30`).toISOString(), narration: r.description, merchant, amount: r.amount, currency: r.currency, kind: r.kind, category: categorise({ merchant, kind: r.kind, rules }).category }; });
  let rows: ImportRow[] = []; let text = body; let aiRows: number | undefined; let truncated: boolean | undefined; let linkInfo: string | undefined; let locked = false;
  const htmlParts = { plain: [] as string[], html: [] as string[] }; collect(msg.payload, htmlParts);
  const link = statementLinkFromHtml(htmlParts.html); const pws = passwordsFor(ctx.pw, bank);
  let attempted = false; let noBrowser = false;
  if (link && pws.length) {
    // ONE password attempt per statement (pws[0]); a failure is recorded as link_failed and never retried automatically.
    const f = await fetchSmartStatementPdf(link, pws[0], ctx.extra); linkInfo = f.info; attempted = !f.noBrowser; noBrowser = !!f.noBrowser;
    if (f.bytes) {
      try {
        text = await pdfToText(f.bytes, pws);
        rows = parseBankStatementText(text, rules).rows;
        if (!rows.length && ctx.ai) { const x = await extractFromText(ctx.ai, text); aiRows = x.rows.length; truncated = x.truncated; rows = toRows(x); }
      } catch (e) { if (e instanceof PdfPasswordError) locked = true; else linkInfo += ` (read failed: ${e instanceof Error ? e.message.slice(0, 80) : "error"})`; }
    }
  } else if (link) linkInfo = "no statement password saved";
  if (!rows.length && !locked) {
    rows = parseBankStatementText(body, rules).rows;
    if (!rows.length && ctx.ai && body.length >= 6000) { const x = await extractFromText(ctx.ai, body); aiRows = x.rows.length; truncated = x.truncated; rows = toRows(x); }
  }
  const base = { v: STMT_V, bank, textChars: text.length, aiRows, truncated, linkInfo, link: link ?? undefined };
  if (noBrowser) return { ...base, status: "no_browser", imported: 0 };
  if (attempted && !rows.length && !linkInfo?.startsWith("pdf")) return { ...base, status: "link_failed", imported: 0 };
  if (locked) return { ...base, status: "locked", imported: 0 };
  if (!rows.length) return { ...base, status: text.length < 6000 && !linkInfo?.startsWith("pdf") ? "no_pdf" : "no_rows", imported: 0, parts: outline(msg.payload), bodyHead: body.replace(/\s+/g, " ").slice(0, 300) };
  const last4 = subject.match(/\*{2,}\s?(\d{4})\b/)?.[1];
  const label = `${bank}${last4 ? " ·" + last4 : ""}`;
  const res = await insertImportRows(db, account.workspace_id, label, rows, "statement");
  return { ...res, ...base, status: "imported", label };
}

/** Unlock a monthly statement PDF with the saved bank password and import its transactions (deduped against email alerts). */
type StmtMeta = { partLog?: string[]; link?: string; linkInfo?: string; bodyHead?: string; v?: number; parts?: string[]; textChars?: number; aiRows?: number; truncated?: boolean; status: string; imported: number; matched?: number; total?: number; liveOnly?: number; addedDebit?: number; matchedDebit?: number; debitTotal?: number; creditTotal?: number; liveOnlyDebit?: number; from?: string; to?: string; label?: string; bank?: string };
async function importStatementPdf(db: Db, account: Account, access: string, msg: Msg, from: string, subject: string, ctx: Ctx, rules: Rule[]): Promise<StmtMeta> {
  const bank = senderInfo(from, ctx.extra).name;
  const pws = passwordsFor(ctx.pw, bank);
  const parts = pdfParts(msg.payload);
  if (!parts.length) {
    // HDFC "Email Account Statement" mails carry the transaction table in the body, with no attachment.
    if (/account statement/i.test(subject)) return importStatementBody(db, account, msg, subject, bank, ctx, rules);
    return { status: "no_pdf", imported: 0, v: STMT_V, parts: outline(msg.payload) };
  }
  if (!pws.length) return { status: "no_password", imported: 0, v: STMT_V };
  const isCard = /credit card|card statement|e-?statement for your .*card/i.test(subject);
  let status = "no_rows"; const meta: StmtMeta = { v: STMT_V, status, imported: 0, matched: 0, total: 0, liveOnly: 0, addedDebit: 0, matchedDebit: 0, debitTotal: 0, creditTotal: 0, liveOnlyDebit: 0, bank };
  for (const part of parts.slice(0, 2)) {
    let att: { data: string } | undefined;
    try {
      att = await gget(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msg.id)}/attachments/${encodeURIComponent(part.body!.attachmentId!)}`, access, "Gmail could not read the statement attachment");
      const text = await pdfToText(new Uint8Array(b64(att!.data)), pws);
      meta.textChars = text.length;
      (meta.partLog ??= []).push(`part ${parts.indexOf(part) + 1} (${part.filename?.slice(-24) ?? "?"}, ${part.body?.size ?? 0}B): opened, ${text.length} chars`);
      // Card statements have no running balance, so the account-statement parser does not apply: Claude reads those.
      let { rows, last4 } = isCard ? { rows: [] as ImportRow[], last4: text.match(/(?:card\s*(?:no|number)\.?\s*[:\-]?\s*)?(?:x{2,}\s?|\*{2,}\s?)(\d{4})\b/i)?.[1] } : parseBankStatementText(text, rules);
      if (!rows.length && ctx.ai) {
        const x = await extractFromText(ctx.ai, text);
        meta.aiRows = x.rows.length; meta.truncated = x.truncated;
        rows = x.rows.map((r): ImportRow => { const merchant = merchantFromNarration(r.description); return { date: new Date(`${r.date}T12:00:00+05:30`).toISOString(), narration: r.description, merchant, amount: r.amount, currency: r.currency, kind: r.kind, category: categorise({ merchant, kind: r.kind, rules }).category }; });
      }
      if (isCard) rows = rows.map((r) => (r.kind === "credit" ? { ...r, ...classifyCardCredit(r.narration) } : r));
      if (!rows.length) { (meta.partLog ??= []).push(`part ${parts.indexOf(part) + 1}: no transaction lines found`); continue; }
      const label = `${bank}${last4 ? " ·" + last4 : ""}`;
      const res = await insertImportRows(db, account.workspace_id, label, rows, "statement");
      for (const k of ["imported", "matched", "total", "liveOnly", "addedDebit", "matchedDebit", "debitTotal", "creditTotal", "liveOnlyDebit"] as const) (meta[k] as number) += res[k];
      meta.from = meta.from && meta.from < (res.from ?? "9") ? meta.from : res.from; meta.to = meta.to && meta.to > (res.to ?? "") ? meta.to : res.to; meta.label = label; status = "imported";
    } catch (e) {
      if (e instanceof PdfPasswordError) { status = "locked"; await keepLockedPdf(msg.id, att?.data); (meta.partLog ??= []).push(`part ${parts.indexOf(part) + 1} (${part.filename?.slice(-24) ?? "?"}, ${part.body?.size ?? 0}B): locked after ${pws.length} saved password(s)`); }
      else if (e instanceof GmailError && !e.retryable) throw e;
      else { status = "error"; console.error("Statement PDF import failed:", e instanceof Error ? e.message : e); }
    }
  }
  meta.status = status;
  return meta;
}

async function processMessage(db: Db, account: Account, access: string, id: string, existingId: string | undefined, rules: Rule[], stats: SyncStats, ctx: Ctx) {
  const msg: Msg = await gget(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`, access, "Gmail could not read a message");
  stats.scanned++;
  const headers = msg.payload?.headers ?? [];
  const header = (n: string) => headers.find((h) => h.name?.toLowerCase() === n.toLowerCase())?.value ?? "";
  const received = msg.internalDate ? new Date(Number(msg.internalDate)).toISOString() : new Date().toISOString();
  const subject = header("Subject");
  const parsed = extractTransaction({ subject, from: header("From"), body: bodyOf(msg), snippet: msg.snippet }, rules, ctx.extra);

  // Never overwrite a user's review decision when re-parsing.
  if (existingId) {
    const { data: reviewed } = await db.from("transactions").select("id").eq("email_message_id", existingId).neq("status", "pending_review").limit(1);
    if (reviewed?.length) {
      await db.from("email_messages").update({ parse_status: status("parsed") }).eq("id", existingId);
      stats.skipped++; return;
    }
    await db.from("transactions").delete().eq("email_message_id", existingId).eq("status", "pending_review");
  }

  // Monthly statement PDFs: unlock with the saved password and import the lines (once per message).
  let pdfMeta: StmtMeta | undefined;
  if (/statement/i.test(subject) && senderInfo(header("From"), ctx.extra).ok) {
    const prev = existingId ? (await db.from("email_messages").select("raw_metadata").eq("id", existingId).maybeSingle()).data?.raw_metadata as { statementPdf?: StmtMeta } | null : null;
    if (prev?.statementPdf?.status === "imported" || (prev?.statementPdf && !Object.keys(ctx.pw).length)) pdfMeta = prev.statementPdf as StmtMeta;
    else { pdfMeta = await importStatementPdf(db, account, access, msg, header("From"), subject, ctx, rules); stats.inserted += pdfMeta.imported; }
  }

  const row = {
    email_account_id: account.id, provider_message_id: id, subject, sender: header("From"), received_at: received,
    snippet: msg.snippet ?? "", content_hash: sha(account.id + ":" + id),
    parse_status: status(parsed ? "parsed" : "ignored"), raw_metadata: { threadId: msg.threadId, ...(parsed?.statement ? { statement: parsed.statement } : {}), ...(pdfMeta ? { statementPdf: pdfMeta } : {}) },
  };
  const { data: stored, error } = await db.from("email_messages").upsert(row, { onConflict: "email_account_id,provider_message_id" }).select("id").single();
  if (error || !stored) { stats.errors++; console.error("email_messages upsert failed", error?.message); return; }
  if (!parsed) return;

  const occurred = parsed.occurredAt ?? received;
  // Everything is stored in INR: convert foreign-currency charges at that day's rate and keep the original in the description.
  if (parsed.currency !== "INR") {
    const c = await toInr(parsed.amount, parsed.currency, occurred);
    parsed.description = `${parsed.description} · ${fxNote(parsed.amount, parsed.currency, c)}`;
    parsed.amount = c.inr; parsed.currency = "INR";
    if (c.approx) parsed.autoConfirm = false;
  }
  // A bank/UPI reference number identifies a payment across senders; otherwise every email is its own event
  // (two identical same-day purchases must both count).
  const fingerprint = sha(parsed.reference ? `${account.workspace_id}|ref|${parsed.reference}` : `${account.workspace_id}|msg|${id}`);
  const { data: tx, error: txError } = await db.from("transactions").upsert({
    workspace_id: account.workspace_id, email_message_id: stored.id, merchant: parsed.merchant, description: parsed.description,
    amount: parsed.amount, currency: parsed.currency, kind: parsed.kind, category: parsed.category, account_label: parsed.accountLabel ?? null,
    occurred_at: occurred, confidence: parsed.confidence, status: parsed.autoConfirm ? "confirmed" : "pending_review", fingerprint, source: "email",
  }, { onConflict: "workspace_id,fingerprint", ignoreDuplicates: true }).select("id");
  if (txError) {
    stats.errors++; console.error("transactions upsert failed", txError.message);
    await db.from("email_messages").delete().eq("id", stored.id); // un-store so the next sync retries it
    return;
  }
  if (tx?.length) {
    stats.inserted++;
    if (parsed.type === "transaction") stats.newTx.push({ merchant: parsed.merchant, amount: parsed.amount, currency: parsed.currency, kind: parsed.kind, category: parsed.category, occurred_at: occurred, account_label: parsed.accountLabel ?? null });
  }
}

export type AccountResult = { id: string; email: string; ok: boolean; error?: string; reauth?: boolean } & Partial<Omit<SyncStats, "newTx">>;

/** Sync one account and persist its progress/outcome on the email_accounts row. */
export async function runAccountSync(db: Db, account: Account, mode: SyncMode, budgetMs: number): Promise<AccountResult> {
  const email = account.email_address ?? "";
  await db.from("email_accounts").update({ sync_state: "fetching", sync_error: null, sync_started_at: new Date().toISOString() }).eq("id", account.id);
  try {
    const stats = await syncAccount(db, account, { mode, budgetMs });
    const { count } = await db.from("transactions").select("id", { count: "exact", head: true }).eq("workspace_id", account.workspace_id);
    await db.from("email_accounts").update({
      // Only mark complete once the whole year has been walked, so incremental runs know the backfill is done.
      sync_state: stats.hasMore ? "extracting" : "complete", sync_error: null, last_synced_at: new Date().toISOString(),
      sync_message_count: stats.scanned, sync_transaction_count: count ?? stats.inserted,
    }).eq("id", account.id);
    // Smart-tag anything the keyword engine could not place, if a Claude key is configured.
    if (stats.newTx.some((t) => t.category === "Uncategorized")) {
      const ai = await loadAi(db, account.workspace_id);
      if (ai) await smartTag(db, account.workspace_id, ai).catch((e) => console.error("Smart tag failed:", e instanceof Error ? e.message : e));
    }
    if (mode === "new" && stats.newTx.length) {
      // Instant Telegram alerts for fresh activity only (never for a historical backfill).
      const recent = stats.newTx.filter((t) => Date.now() - Date.parse(t.occurred_at) < 3 * 864e5);
      await notifyNewTransactions(db, account.workspace_id, recent).catch((e) => console.error("Telegram alert failed:", e instanceof Error ? e.message : e));
    }
    const { newTx: _omit, ...rest } = stats;
    return { id: account.id, email, ok: true, ...rest };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Sync failed.";
    const reauth = e instanceof GmailError && e.reauth;
    await db.from("email_accounts").update({ sync_state: "failed", sync_error: message }).eq("id", account.id);
    if (reauth) await db.from("email_accounts").update({ status: "needs_reauth" }).eq("id", account.id);
    console.error("Gmail sync failed:", email, message);
    return { id: account.id, email, ok: false, error: message, reauth };
  }
}

/** Sync every account in turn, splitting the time budget between them. */
export async function runAccountsSync(db: Db, accounts: Account[], mode: SyncMode, totalBudgetMs: number) {
  const per = Math.floor(totalBudgetMs / Math.max(1, accounts.length));
  const results: AccountResult[] = [];
  for (const a of accounts) results.push(await runAccountSync(db, a, mode, per));
  const sum = (k: "scanned" | "inserted" | "skipped" | "errors") => results.reduce((s, r) => s + (r[k] ?? 0), 0);
  return {
    ok: results.length > 0 && results.every((r) => r.ok), accounts: results,
    scanned: sum("scanned"), inserted: sum("inserted"), skipped: sum("skipped"), errors: sum("errors"),
    hasMore: results.some((r) => r.hasMore), reauth: results.some((r) => r.reauth),
    error: results.filter((r) => !r.ok).map((r) => `${r.email}: ${r.error}`).join(" | ") || undefined,
  };
}

export type SenderCandidate = { domain: string; count: number; sample: string; account: string };

/** Find bank-looking senders in the connected inboxes that are not allowed yet (headers only; nothing is stored). */
export async function discoverSenders(db: Db, accounts: Account[], extra: string[]): Promise<SenderCandidate[]> {
  const found = new Map<string, SenderCandidate>();
  const q = 'newer_than:150d ("debited" OR "credited" OR "a/c" OR "UPI" OR "account statement" OR "e-statement" OR "transaction alert" OR "NEFT" OR "IMPS") -category:promotions';
  for (const a of accounts) {
    try {
      const access = await getAccessToken(db, a);
      const list = await gget(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=80&q=${encodeURIComponent(q)}`, access, "Gmail could not list messages");
      for (const m of (list.messages ?? []).slice(0, 80) as Array<{ id: string }>) {
        const msg = await gget(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, access, "Gmail could not read a message");
        const h = (n: string) => msg.payload?.headers?.find((x: { name: string }) => x.name.toLowerCase() === n)?.value ?? "";
        const from = h("from"); const domain = (from.match(/<([^>]+)>/)?.[1] ?? from).split("@")[1]?.toLowerCase().replace(/[>\s]+$/, "");
        if (!domain || senderInfo(from, extra).ok) continue;
        const cur = found.get(domain);
        found.set(domain, cur ? { ...cur, count: cur.count + 1 } : { domain, count: 1, sample: h("subject").slice(0, 80), account: a.email_address ?? "" });
      }
    } catch (e) { if (!(e instanceof GmailError && e.retryable)) console.error("Sender discovery failed:", e instanceof Error ? e.message : e); }
  }
  return [...found.values()].sort((x, y) => y.count - x.count).slice(0, 15);
}
