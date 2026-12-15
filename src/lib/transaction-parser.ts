import { z } from "zod";
import { categorise, normaliseMerchant, type Rule } from "./categorize.ts";
import { senderInfo } from "./senders.ts";

// v3: strict, bank/UPI-only, event-based. Bump to force a rescan of previously stored messages.
export const PARSER_VERSION = 3;

export const ParsedTransaction = z.object({
  type: z.enum(["transaction", "statement"]),
  merchant: z.string().min(1),
  amount: z.number().positive(),
  currency: z.string().default("INR"),
  kind: z.enum(["debit", "credit", "refund", "transfer", "fee", "unknown"]),
  category: z.string(),
  confidence: z.number().min(0).max(1),
  autoConfirm: z.boolean(),
  description: z.string(),
  accountLabel: z.string().optional(),
  reference: z.string().optional(),
  vpa: z.string().optional(),
  occurredAt: z.string().optional(), // ISO; when absent the email date is used
  statement: z.object({ totalDue: z.number().optional(), minDue: z.number().optional(), dueDate: z.string().optional(), last4: z.string().optional(), bank: z.string() }).optional(),
});
export type ParsedTransaction = z.infer<typeof ParsedTransaction>;
export type EmailInput = { subject: string; from: string; body: string; snippet?: string };

const CUR = "INR|Rs\\.?|₹|USD|US\\$|\\$|EUR|€|GBP|£|AED|SGD|CAD|AUD";
const NUM = "\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?";
const AMT = `(?:${CUR})\\s?(${NUM})`;
const AMT_G = new RegExp(`(${CUR})\\s?(${NUM})`, "gi"); // groups: 1 = currency token, 2 = number
const CODES: Array<[RegExp, string]> = [[/^(?:inr|rs\.?|₹)$/i, "INR"], [/^(?:usd|us\$|\$)$/i, "USD"], [/^(?:eur|€)$/i, "EUR"], [/^(?:gbp|£)$/i, "GBP"], [/^aed$/i, "AED"], [/^sgd$/i, "SGD"], [/^cad$/i, "CAD"], [/^aud$/i, "AUD"]];
const curCode = (tok: string) => CODES.find(([re]) => re.test(tok.trim()))?.[1] ?? "INR";
const num = (s: string) => Number(s.replace(/,/g, ""));

// Amounts that are balances/limits/charges-info, never the transaction itself.
const NOT_TXN_AMOUNT = /(avl|avail\w*|limit|balance|bal\b|outstanding|minimum|min\.?|due|reward|points|fee|charge)\W{0,12}$/i;

const DECLINED = /\b(declin\w*|unsuccessful|failed|failure|not (?:be )?(?:processed|completed)|incorrect pin|invalid pin|switched off|insufficient (?:funds|balance)|blocked)\b/i;
const NOISE = /\b(otp|one[- ]time password|application|kyc|welcome|congratulations|pre-?approved|apply now|offer|upgrade|activate\w*|registration|reset|enrol\w*|e-?mandate|nominee|password|pin (?:for|is)|credit limit (?:increase|enhancement))\b/i;

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function toIso(d: number, m: number, y: number): string | undefined {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2015 || y > 2100) return undefined;
  return new Date(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T12:00:00+05:30`).toISOString();
}
export function findDate(text: string): string | undefined {
  let m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/);
  if (m) return toIso(+m[1], +m[2], +m[3]);
  m = text.match(/\b(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-,\s]+(\d{2,4})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) return toIso(+m[1], MONTHS[m[2].toLowerCase()], +m[3]);
  return undefined;
}

function firstTxnAmount(seg: string): { value: number; index: number; currency: string } | null {
  for (const m of seg.matchAll(AMT_G)) {
    const before = seg.slice(Math.max(0, (m.index ?? 0) - 18), m.index ?? 0);
    if (NOT_TXN_AMOUNT.test(before)) continue;
    const value = num(m[2]);
    if (value > 0 && value < 1e9) return { value, index: m.index ?? 0, currency: curCode(m[1]) };
  }
  return null;
}

const last4 = (t: string) => t.match(/(?:ending(?: with| in)?|card(?: no\.?)?|a\/c(?: no\.?)?|account(?: no\.?)?)\s*[:\-]?\s*\(?\s*(?:x{2,}|\*{2,}|X{2,})?\s*(\d{4})\b|\((\d{4})\)|\bx{2,}\s?(\d{4})\b|\bending\s+(\d{2})\b/i);
const VPA = /\b([\w.\-]{2,}@[a-z]{2,})\b/i;
const REF = /(?:upi\s*)?(?:transaction\s*)?(?:reference|ref|rrn|txn\s*(?:id|no))\s*(?:no\.?|number|id)?\.?\s*(?:is\s*)?[:\-#]?\s*([A-Z0-9]{9,24})\b/i;

function merchantFrom(seg: string, kind: string): { merchant: string; vpa?: string } {
  const vpa = seg.match(VPA)?.[1];
  // "to VPA name@bank NAME on ..." — payee name often follows the VPA.
  const afterVpa = seg.match(/VPA\s+[\w.\-]+@[a-z]+\s+([A-Za-z][A-Za-z0-9 &.'\-]{1,40}?)(?=\s+(?:on|ref|upi|dated|\(|\.)|\s*$)/i)?.[1];
  const prep = kind === "credit" || kind === "refund" ? "from|by" : "at|to|towards";
  const named = seg.match(new RegExp(`\\b(?:${prep})\\s+(?!(?:inform|notify|advise|let|know|you|us|your|the|a/c|account|card|vpa|credit|debit|bank|upi|xx|x{2,}|\\d)\\b)([A-Za-z0-9][A-Za-z0-9 &.'*/_\\-]{1,48}?)(?=\\s+(?:on|using|via|with|from|dated|vide|ref|through|for|is|has|\\bin\\b|upi|credit|debit|bank)\\b|\\s*[(,]|\\.\\s|\\.(?=[A-Z])|\\s*$)`, "i"))?.[1];
  const raw = afterVpa || named || (vpa ? vpa.split("@")[0] : "");
  return { merchant: normaliseMerchant(raw), vpa };
}

function parseStatement(subject: string, body: string, bank: string): ParsedTransaction | null {
  const text = `${subject}\n${body}`;
  if (!/\b(e-?statement|statement of account|account statement|credit card statement|monthly statement|statement (?:is )?(?:ready|available|for))\b/i.test(subject + " " + body.slice(0, 300))) return null;
  const grab = (re: RegExp) => { const m = text.match(re); return m ? num(m[1]) : undefined; };
  const totalDue = grab(new RegExp(`total\\s+(?:amount\\s+)?due\\D{0,14}${AMT}`, "i")) ?? grab(new RegExp(`(?:amount|payment)\\s+due\\D{0,14}${AMT}`, "i"));
  const minDue = grab(new RegExp(`min(?:imum)?\\s+(?:amount\\s+)?due\\D{0,14}${AMT}`, "i"));
  const dueDate = (() => { const m = text.match(/(?:payment\s+)?due\s+date\D{0,6}(\d{1,2}[-/. ][A-Za-z0-9]{1,3}[-/. ]\d{2,4})/i); return m ? findDate(m[1]) : undefined; })();
  if (totalDue === undefined && minDue === undefined) return null;
  const l4 = last4(text);
  const card = l4?.[1] || l4?.[2] || l4?.[3] || l4?.[4];
  const when = findDate(subject) ?? findDate(text.slice(0, 600));
  const amount = totalDue ?? minDue!;
  const dueTxt = dueDate ? ` · Due ${dueDate.slice(0, 10)}` : "";
  return {
    type: "statement", merchant: `${bank} statement`, amount, currency: "INR", kind: "unknown", category: "Statement", confidence: 0.9, autoConfirm: true,
    description: `Total due ₹${(totalDue ?? 0).toLocaleString("en-IN")}${minDue !== undefined ? ` · Min ₹${minDue.toLocaleString("en-IN")}` : ""}${dueTxt}`,
    accountLabel: card ? `${bank} ·${card}` : bank, occurredAt: when,
    statement: { totalDue, minDue, dueDate: dueDate?.slice(0, 10), last4: card, bank },
  };
}

export function extractTransaction(input: EmailInput, rules: Rule[] = [], extraSenders: string[] = []): ParsedTransaction | null {
  const sender = senderInfo(input.from, extraSenders);
  if (!sender.ok) return null; // not a bank / UPI sender: never financial data
  const subject = (input.subject || "").trim();
  const body = ((input.body || "") + "\n" + (input.snippet || "")).replace(/\s+/g, " ").slice(0, 30_000);

  const statement = parseStatement(subject, body, sender.name);
  if (statement) return ParsedTransaction.parse(statement);

  const head = subject + " " + body.slice(0, 500);
  if (DECLINED.test(head)) return null; // the money never moved
  const lower = `${subject} ${body}`.toLowerCase();

  // A real alert states an event with an amount. Anything else from a bank is marketing / service mail.
  const strong =
    new RegExp(`(?:${CUR})\\s?(?:${NUM})\\s+(?:has been |was |is )?(?:spent|debited|credited|withdrawn|paid|deposited|received)\\b`, "i").test(body) ||
    new RegExp(`\\b(?:debited|credited|spent|withdrawn|deposited)\\b[^.]{0,50}(?:${CUR})\\s?(?:${NUM})`, "i").test(body) ||
    new RegExp(`payment of (?:${CUR})\\s?(?:${NUM}) has been received`, "i").test(body) ||
    new RegExp(`(?:${CUR})\\s?(?:${NUM})[^.]{0,40}\\b(?:refund(?:ed)?|reversed)\\b|\\b(?:refund|reversal)\\b[^.]{0,60}(?:${CUR})\\s?(?:${NUM})`, "i").test(body);
  if (!strong) return null;
  if (NOISE.test(subject) && !/\b(spent|debited|credited|swiped|payment (?:received|of))\b/i.test(subject + " " + body.slice(0, 200))) return null;

  const amt = firstTxnAmount(body);
  if (!amt) return null;
  const seg = body.slice(Math.max(0, amt.index - 60), amt.index + 260).split(/\b(?:avl|avail(?:able)?|not you|if not|call |download|click|questions)\b/i)[0];

  const cardPayment = /payment (?:of [^.]{0,30})?(?:has been )?received towards your .{0,40}credit card|thank you for (?:making )?(?:a |the )?payment on your .{0,30}credit card|payment received towards/i.test(lower);
  let kind: ParsedTransaction["kind"];
  if (cardPayment) kind = "transfer";
  else if (/\b(refund(?:ed)?|reversal|reversed)\b/i.test(seg)) kind = "refund";
  else if (/\b(debited|spent|swiped|paid|withdrawn|purchase|charged)\b/i.test(seg)) kind = "debit";
  else if (/\b(credited|received|deposited)\b/i.test(seg)) kind = "credit";
  else return null;

  const { merchant: m0, vpa } = merchantFrom(seg, kind);
  const reference = body.match(REF)?.[1];
  const l4 = last4(seg) ?? last4(body.slice(0, 600));
  const card = l4?.[1] || l4?.[2] || l4?.[3] || l4?.[4];
  const isCredit = kind === "credit" || kind === "refund";
  let merchant = m0;
  if (cardPayment) merchant = `${sender.name} credit card`;
  if (!merchant) merchant = vpa ? vpa.split("@")[0] : isCredit ? `Credit from ${sender.name}` : "";
  if (!merchant) return null;

  const cat = categorise({ merchant, vpa, kind, rules, cardPayment });
  // Identified amount + direction + (merchant or ref) from a verified bank sender: safe to auto-confirm.
  const confidence = Math.min(0.95, 0.7 + (reference ? 0.1 : 0) + (card ? 0.05 : 0) + (m0 ? 0.1 : 0));
  const when = findDate(seg) ?? findDate(body.slice(0, 700));
  const verb = cardPayment ? "Credit card bill payment (not counted as spend or income)" : kind === "debit" ? "Debit" : kind === "credit" ? "Credit" : kind === "refund" ? "Refund" : "Transfer";
  return ParsedTransaction.parse({
    type: "transaction", merchant: merchant.slice(0, 80), amount: amt.value, currency: amt.currency, kind, category: cat.category, confidence,
    autoConfirm: confidence >= 0.8, description: `${verb} via ${sender.name}${vpa ? ` · ${vpa}` : ""}`,
    accountLabel: card ? `${sender.name} ·${card}` : sender.name, reference, vpa, occurredAt: when,
  });
}
