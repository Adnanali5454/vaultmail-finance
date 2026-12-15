import { categorise, normaliseMerchant, type Rule } from "./categorize.ts";

export type ImportRow = { date: string; narration: string; merchant: string; amount: number; currency: string; kind: "debit" | "credit" | "transfer" | "refund"; category: string; ref?: string };

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  const delim = (text.split("\n", 5).join("\n").match(/\t/g)?.length ?? 0) > 3 ? "\t" : ",";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  return rows;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseDateCell(s: string): string | undefined {
  s = s.trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/., ]+(\d{2,4})/)) && MONTHS[m[2].toLowerCase()]) { d = +m[1]; mo = MONTHS[m[2].toLowerCase()]; y = +m[3]; }
  else return undefined;
  if (y < 100) y += 2000;
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return undefined;
  return new Date(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}T12:00:00+05:30`).toISOString();
}

const toNum = (s: string | undefined): number => {
  if (!s) return 0;
  const neg = /^\(.*\)$|^-/.test(s.trim());
  const n = Number(s.replace(/[^\d.]/g, "")); return Number.isFinite(n) ? (neg ? -n : n) : 0;
};

/** Pull the payee out of typical bank narrations (UPI/IMPS/NEFT/POS). */
export function merchantFromNarration(n: string): string {
  const s = n.replace(/\s+/g, " ").trim();
  let m = s.match(/^UPI[/\-](?:\d{9,}[/\-])?(?:DR|CR)?[/\-]?([^/\-@]{3,40})[/\-]/i) || s.match(/UPI[/\-][^/\-]*[/\-]([A-Za-z][A-Za-z .&']{2,40})[/\-]/i);
  if (m?.[1] && !/^\d+$/.test(m[1].trim())) return normaliseMerchant(m[1]);
  m = s.match(/^(?:IMPS|NEFT|RTGS)[/\-][^/\-]*[/\-]([A-Za-z][A-Za-z .&']{2,40})/i);
  if (m?.[1]) return normaliseMerchant(m[1]);
  m = s.match(/^(?:POS|ECOM|PUR|PURCHASE)[ /\-]+(?:\d{4,}[Xx*]*\d*[ /\-]+)?([A-Za-z][A-Za-z0-9 .&'*]{2,40})/i);
  if (m?.[1]) return normaliseMerchant(m[1]);
  return normaliseMerchant(s.replace(/\b\d{6,}\b/g, "").replace(/[/\\|]+/g, " ").slice(0, 45)) || "Unidentified merchant";
}

const H = {
  date: /^(?:txn |transaction |value |posting )?date$|^date\b/i,
  narr: /narration|description|particulars|remarks|details|transaction (?:remarks|details)|merchant/i,
  debit: /debit|withdrawal|\bdr\b|paid out|money out/i,
  credit: /credit|deposit|\bcr\b|paid in|money in/i,
  amount: /^amount|amount \(inr\)|txn amount|transaction amount/i,
  type: /^(?:dr\/?cr|type|cr\/?dr|transaction type)$/i,
  ccy: /currency|ccy/i,
  ref: /ref|chq|cheque|utr|txn id|transaction id/i,
};

export function parseStatementCsv(text: string, rules: Rule[] = []): { rows: ImportRow[]; skipped: number; headerFound: boolean } {
  const grid = parseCsv(text);
  const hi = grid.findIndex((r) => r.some((c) => H.date.test(c)) && r.some((c) => H.narr.test(c)) && (r.some((c) => H.debit.test(c) || H.credit.test(c) || H.amount.test(c))));
  if (hi < 0) return { rows: [], skipped: 0, headerFound: false };
  const head = grid[hi];
  const idx = (re: RegExp) => head.findIndex((c) => re.test(c));
  const iDate = idx(H.date), iNarr = idx(H.narr), iDebit = idx(H.debit), iCredit = idx(H.credit), iAmt = idx(H.amount), iType = idx(H.type), iCcy = idx(H.ccy), iRef = idx(H.ref);
  const rows: ImportRow[] = []; let skipped = 0;
  for (const r of grid.slice(hi + 1)) {
    const date = parseDateCell(r[iDate] ?? "");
    if (!date) { skipped++; continue; }
    let debit = iDebit >= 0 ? Math.abs(toNum(r[iDebit])) : 0, credit = iCredit >= 0 ? Math.abs(toNum(r[iCredit])) : 0;
    if (!debit && !credit && iAmt >= 0) {
      const raw = r[iAmt] ?? ""; const a = toNum(raw); const t = (iType >= 0 ? r[iType] : raw).toLowerCase();
      if (/\bcr\b|credit/.test(t) && !/\bdr\b|debit/.test(t)) credit = Math.abs(a); else if (/\bdr\b|debit/.test(t) || a < 0) debit = Math.abs(a); else credit = Math.abs(a);
    }
    const amount = debit || credit;
    if (!amount) { skipped++; continue; }
    const narration = (r[iNarr] ?? "").trim();
    const merchant = merchantFromNarration(narration);
    const kind = debit ? "debit" as const : "credit" as const;
    const cat = categorise({ merchant, vpa: narration.match(/[\w.\-]{2,}@[a-z]{2,}/i)?.[0], kind, rules });
    rows.push({ date, narration, merchant, amount, currency: (iCcy >= 0 && r[iCcy]?.trim().toUpperCase().slice(0, 3)) || "INR", kind, category: cat.category, ref: iRef >= 0 ? r[iRef] || undefined : undefined });
  }
  return { rows, skipped, headerFound: true };
}
