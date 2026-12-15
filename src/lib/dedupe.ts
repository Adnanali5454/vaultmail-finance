// Pure helpers for statement imports (no server imports, so they are unit-tested).
export type Kind = "debit" | "credit" | "transfer" | "refund";

const DAY = 864e5;
const PAYMENT = /payment\s*(?:received|recd|rec'd|-?\s*thank)|thank you for (?:your )?payment|repayment|bbps|\bneft\b|\bimps\b|upi\s*payment|auto\s*-?\s*debit|autopay|online payment|net ?banking payment/i;

/** On a credit-card statement, credits are bill payments (a transfer between your own accounts) or refunds — never income. */
export function classifyCardCredit(narration: string): { kind: "transfer" | "refund"; category: string } {
  return PAYMENT.test(narration) ? { kind: "transfer", category: "Credit card payment" } : { kind: "refund", category: "Refunds" };
}

/**
 * Card purchases arrive twice: as an instant email alert (no reference number) and again on the monthly statement.
 * Drop incoming statement rows that match an existing alert (same kind and amount, within 1 day), one-to-one.
 */
export function dropNearDuplicates<T extends { date: string; amount: number; kind: Kind }>(incoming: T[], existing: Array<{ occurred_at: string; amount: number | string; kind: string }>): { keep: T[]; dropped: number } {
  const pool = existing.map((e) => ({ t: Date.parse(e.occurred_at), amount: Number(e.amount), kind: e.kind, used: false }));
  const keep: T[] = []; let dropped = 0;
  for (const r of incoming) {
    const t = Date.parse(r.date);
    const hit = pool.find((e) => !e.used && e.kind === r.kind && Math.abs(e.amount - r.amount) < 0.005 && Math.abs(e.t - t) <= DAY * 1.5);
    if (hit) { hit.used = true; dropped++; } else keep.push(r);
  }
  return { keep, dropped };
}

type Existing = { id?: string; occurred_at: string; amount: number | string; kind: string; fingerprint?: string };
export type Reconciled<T> = { keep: T[]; matched: number; matchedDebit: number; liveOnly: number; liveOnlyDebit: number };

/**
 * Tally a statement against what live email capture already stored.
 * 1) same fingerprint (bank/UPI reference) = same payment; 2) otherwise same kind + amount within 1.5 days, one-to-one.
 * `keep` = statement lines live capture MISSED (to add); `liveOnly` = live items the statement does not contain.
 */
export function reconcileRows<T extends { occurred_at: string; amount: number; kind: string; fingerprint: string }>(incoming: T[], existing: Existing[]): Reconciled<T> {
  const pool = existing.map((e) => ({ ...e, t: Date.parse(e.occurred_at), amount: Number(e.amount), used: false }));
  const byFp = new Map(pool.filter((e) => e.fingerprint).map((e) => [e.fingerprint!, e]));
  const keep: T[] = []; let matched = 0; let matchedDebit = 0;
  const hit = (e: { used: boolean; amount: number }, r: T) => { e.used = true; matched++; if (r.kind === "debit") matchedDebit += r.amount; };
  const rest: T[] = [];
  for (const r of incoming) { const e = byFp.get(r.fingerprint); if (e && !e.used) hit(e, r); else rest.push(r); }
  for (const r of rest) {
    const t = Date.parse(r.occurred_at);
    const e = pool.find((x) => !x.used && x.kind === r.kind && Math.abs(x.amount - r.amount) < 0.005 && Math.abs(x.t - t) <= DAY * 1.5);
    if (e) hit(e, r); else keep.push(r);
  }
  const left = pool.filter((e) => !e.used);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { keep, matched, matchedDebit: r2(matchedDebit), liveOnly: left.length, liveOnlyDebit: r2(left.filter((e) => e.kind === "debit").reduce((s, e) => s + e.amount, 0)) };
}
