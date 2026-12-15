import { NextRequest, NextResponse } from "next/server";
import { getCtx } from "@/lib/server-data";
import { parseStatementCsv, merchantFromNarration, type ImportRow } from "@/lib/csv-import";
import { categorise, type Rule } from "@/lib/categorize";
import { extractFromPdf, loadAi } from "@/lib/ai";
import { insertImportRows } from "@/lib/import-rows";
import { parseBankStatementText, pdfToText, PdfPasswordError } from "@/lib/pdf-statement";
import { loadPasswordMap, passwordsFor } from "@/lib/statement-passwords";
import { extractFromText } from "@/lib/ai";
import { classifyCardCredit } from "@/lib/dedupe";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const MAX_BYTES = 4 * 1024 * 1024; // Vercel's request body limit is 4.5 MB

/** Import a bank/card statement: CSV (parsed directly) or PDF (read by Claude). Re-importing the same file adds nothing. */
export async function POST(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: "Choose a statement file (CSV or PDF)." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "File is larger than 4 MB. Export a shorter date range." }, { status: 413 });
  const label = String(form?.get("label") ?? "").trim().slice(0, 60) || file.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Imported";
  const { data: rulesData } = await c.db.from("category_rules").select("match_text,category").eq("workspace_id", c.wsId);
  const rules = (rulesData ?? []) as Rule[];

  let rows: ImportRow[] = []; let note = ""; let isCard = /credit card|card statement/i.test(`${label} ${file.name}`);
  const isPdf = /pdf$/i.test(file.name) || file.type === "application/pdf";
  if (!isPdf) {
    const parsed = parseStatementCsv(await file.text(), rules);
    if (!parsed.headerFound) return NextResponse.json({ error: "Could not find the column headers. The file needs Date, Narration/Description and Debit/Credit (or Amount) columns." }, { status: 422 });
    rows = parsed.rows;
  } else {
    const ai = await loadAi(c.db, c.wsId);
    const typed = String(form?.get("password") ?? "");
    const saved = passwordsFor(await loadPasswordMap(c.db, c.wsId), label);
    const all = Object.values(await loadPasswordMap(c.db, c.wsId));
    const buf = new Uint8Array(await file.arrayBuffer());
    let text = "";
    try { text = await pdfToText(buf, [...(typed ? [typed] : []), ...saved, ...all]); }
    catch (e) {
      if (e instanceof PdfPasswordError) return NextResponse.json({ error: "This PDF is locked. Save its password under Settings → Statement PDF passwords, or type it in the password box here." }, { status: 422 });
      text = ""; // not text-extractable (e.g. scanned) — fall through to Claude's PDF reader
    }
    if (/credit card/i.test(text.slice(0, 4000))) isCard = true;
    if (text && !isCard) { const det = parseBankStatementText(text, rules); rows = det.rows; if (!label || label === file.name.replace(/\.[^.]+$/, "")) { /* keep user-supplied label */ } }
    if (!rows.length) {
      if (!ai) return NextResponse.json({ error: "Could not read transactions from this PDF automatically. Add your Claude API key in Settings to let Claude read it, or upload the CSV export." }, { status: 422 });
      try {
        const x = text ? await extractFromText(ai, text) : await extractFromPdf(ai, Buffer.from(buf).toString("base64"));
        rows = x.rows.map((r) => { const merchant = merchantFromNarration(r.description); return { date: new Date(`${r.date}T12:00:00+05:30`).toISOString(), narration: r.description, merchant, amount: r.amount, currency: r.currency, kind: r.kind, category: categorise({ merchant, kind: r.kind, rules }).category }; });
        if (x.truncated) note = "The statement was long; only the first part could be read. Import the rest as a CSV or split the PDF.";
      } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the PDF" }, { status: 422 }); }
    }
  }
  if (!rows.length) return NextResponse.json({ error: "No transactions were found in this file." }, { status: 422 });

  if (isCard) rows = rows.map((r) => (r.kind === "credit" ? { ...r, ...classifyCardCredit(r.narration) } : r));
  let result: Awaited<ReturnType<typeof insertImportRows>>;
  try { result = await insertImportRows(c.db, c.wsId, label, rows, "statement"); }
  catch (e) { console.error("Import insert failed", e instanceof Error ? e.message : e); return NextResponse.json({ error: e instanceof Error ? e.message : "Import failed" }, { status: 500 }); }
  const { imported } = result;
  return NextResponse.json({ ok: true, imported, duplicates: result.duplicates, matched: result.matched, liveOnly: result.liveOnly, total: result.total, found: rows.length, label, note });
}
