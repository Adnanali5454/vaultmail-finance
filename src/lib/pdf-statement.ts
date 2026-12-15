import { categorise, type Rule } from "./categorize.ts";
import { merchantFromNarration, parseDateCell, type ImportRow } from "./csv-import.ts";

import { passwordVariants } from "./password-match.ts";
export class PdfPasswordError extends Error {}

// unpdf's bundled pdf.js calls Promise.try, which Node < 24 lacks.
function polyfill() {
  const P = Promise as unknown as { try?: (fn: (...a: unknown[]) => unknown, ...a: unknown[]) => Promise<unknown> };
  if (!P.try) P.try = (fn, ...args) => new Promise((resolve) => resolve(fn(...args)));
}

/** Extract text from a PDF, trying each password in turn (and no password). Throws PdfPasswordError if it stays locked. */
export async function pdfToText(buf: Uint8Array, passwords: string[]): Promise<string> {
  polyfill();
  const { extractText, getDocumentProxy } = await import("unpdf");
  let locked = false;
  for (const password of [...new Set([...passwordVariants(passwords), ""])]) {
    try {
      const pdf = await getDocumentProxy(new Uint8Array(buf), password ? { password } : {});
      const { text } = await extractText(pdf, { mergePages: false });
      return (Array.isArray(text) ? text : [text]).join("\n");
    } catch (e) {
      const name = (e as { name?: string })?.name ?? ""; const msg = e instanceof Error ? e.message : "";
      if (name === "PasswordException" || /password/i.test(msg)) { locked = true; continue; }
      throw e;
    }
  }
  throw new PdfPasswordError(locked ? "This PDF is locked and none of the saved passwords opened it." : "Could not read this PDF.");
}

const NUM = String.raw`[\d,]+\.\d{2}`;
const DATE = String.raw`(?:\d{2}[/-]\d{2}[/-]\d{2,4}|\d{1,2}[ -][A-Za-z]{3}[a-z]*,?[ -]\d{2,4})`;
// narration/ref, optional value date, amount (optionally tagged (Dr)/(Cr), as Kotak prints it), closing balance (optionally tagged)
const TAIL = new RegExp(String.raw`^(.*?)\s+(?:(${DATE})\s+)?(${NUM})\s*(?:\(?(Dr|Cr)\)?)?\s+(${NUM})\s*(?:\(?(?:Dr|Cr)\)?)?$`, "i");
const SKIP = /page \d|statement (?:of|from|period)|summary|opening balance|closing balance|branch|account (?:no|number|type|status)|address|ifsc|micr|customer|cust id|nomination|registered|www\.|generated|computer|^date\b|narration|withdrawal|deposit amt|hdfc bank limited|gstin|rtgs|joint holders/i;
const CREDIT_HINT = /\b(?:neft cr|imps[- ]cr|salary|int\.?\s?pd|interest|refund|reversal|rev-|credit|cashback|deposit)\b/i;
const n = (s: string) => Number(s.replace(/,/g, ""));

/**
 * Parse an Indian bank-account statement (HDFC-style: Date, Narration, Ref, Value Date, Withdrawal/Deposit, Balance).
 * Direction is inferred from how the running balance moves, which is far more reliable than column position in extracted text.
 */
export function parseBankStatementText(text: string, rules: Rule[] = []): { rows: ImportRow[]; last4?: string } {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const last4 = text.match(/account\s*(?:no|number)\.?\s*[:\-]?\s*(\d{6,18})/i)?.[1]?.slice(-4);
  const opening = text.match(/opening\s+balance[^\d\n]{0,40}([\d,]+\.\d{2})/i);
  type Rec = { date: string; narr: string; amount: number; balance: number; mark?: "debit" | "credit" };
  const mk = (m: string | undefined): Rec["mark"] => (m ? (/cr/i.test(m) ? "credit" : "debit") : undefined);
  const recs: Rec[] = [];
  let pending: { date: string; narr: string } | undefined; // dated line whose amounts are on a following (wrapped) line
  for (const line of lines) {
    const head = line.match(new RegExp(String.raw`^(?:\d{1,4}[.)]?\s+)?(${DATE})\s+(.*)$`));
    if (head) {
      pending = undefined;
      const iso = parseDateCell(head[1]);
      if (!iso) continue;
      const t = head[2].match(TAIL);
      if (t) recs.push({ date: iso, narr: t[1].trim(), amount: n(t[3]), balance: n(t[5]), mark: mk(t[4]) });
      else if (!SKIP.test(line)) pending = { date: iso, narr: head[2].trim() };
      continue;
    }
    if (pending) {
      const t = line.match(TAIL);
      if (t) { recs.push({ date: pending.date, narr: `${pending.narr} ${t[1]}`.trim(), amount: n(t[3]), balance: n(t[5]), mark: mk(t[4]) }); pending = undefined; }
      else if (!SKIP.test(line) && line.length < 90) pending.narr += " " + line;
      continue;
    }
    // Wrapped narration after the amounts: continuation lines carry no date and no amounts.
    const last = recs[recs.length - 1];
    if (last && !new RegExp(NUM).test(line) && !SKIP.test(line) && line.length < 90) last.narr += " " + line;
  }
  const rows: ImportRow[] = [];
  let prev = opening ? n(opening[1]) : undefined;
  let chainOk = 0;
  for (const r of recs) {
    let kind: "debit" | "credit";
    if (r.mark) { kind = r.mark; if (prev !== undefined && Math.abs(prev + (kind === "credit" ? r.amount : -r.amount) - r.balance) < 0.015) chainOk++; }
    else if (prev !== undefined && Math.abs(prev - r.amount - r.balance) < 0.015) { kind = "debit"; chainOk++; }
    else if (prev !== undefined && Math.abs(prev + r.amount - r.balance) < 0.015) { kind = "credit"; chainOk++; }
    else kind = CREDIT_HINT.test(r.narr) ? "credit" : "debit";
    prev = r.balance;
    const narration = r.narr.replace(/\s+/g, " ");
    const merchant = merchantFromNarration(narration);
    const ref = narration.match(/(?:^|\D)(?:0{0,4})(\d{12})(?!\d)/)?.[1]; // UPI RRN: lets us match the same payment from the email alert
    rows.push({ date: r.date, narration, merchant, amount: r.amount, currency: "INR", kind, category: categorise({ merchant, vpa: narration.match(/[\w.\-]{2,}@[a-z]{2,}/i)?.[0], kind, rules }).category, ref });
  }
  // A real account statement has a running balance that adds up. If it doesn't (e.g. a credit-card statement), don't guess.
  const checkable = recs.length - (opening ? 0 : 1);
  if (checkable >= 3 && chainOk / checkable < 0.6) return { rows: [], last4 };
  return { rows, last4 };
}
