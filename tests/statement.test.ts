import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBankStatementText } from "../src/lib/pdf-statement.ts";
import { classifyCardCredit, dropNearDuplicates, reconcileRows } from "../src/lib/dedupe.ts";
import { passwordsFor } from "../src/lib/password-match.ts";

// Synthetic HDFC-style text (made-up numbers). Direction must come from the running balance.
const TEXT = `HDFC BANK LIMITED
Account No : 50100123456789
Statement of account
Opening Balance 10,000.00
Date Narration Chq./Ref.No. Value Dt Withdrawal Amt. Deposit Amt. Closing Balance
01/10/26 UPI-SWIGGY-SWIGGY@ICICI-ICIC0000001-612345678901-UPI 0000612345678901 01/10/26 450.00 9,550.00
02/10/26 NEFT CR-ACME CORP-SALARY OCT N123456 02/10/26 85,000.00 94,550.00
03/10/26 POS 4000XXXXXXXX1234 THIRD WAVE COFFEE
BANGALORE 0000012345 03/10/26 278.99 94,271.01
Page 1 of 2`;

test("HDFC-style statement: direction from balance movement, wrapped narration, UPI ref", () => {
  const { rows, last4 } = parseBankStatementText(TEXT);
  assert.equal(last4, "6789"); assert.equal(rows.length, 3);
  assert.equal(rows[0].kind, "debit"); assert.equal(rows[0].amount, 450); assert.equal(rows[0].ref, "612345678901"); assert.equal(rows[0].merchant, "Swiggy");
  assert.equal(rows[1].kind, "credit"); assert.equal(rows[1].amount, 85000);
  assert.equal(rows[2].kind, "debit"); assert.equal(rows[2].amount, 278.99); assert.match(rows[2].narration, /BANGALORE/);
});

test("without an opening balance the first line falls back to narration hints, the rest use balances", () => {
  const { rows } = parseBankStatementText(TEXT.replace("Opening Balance 10,000.00\n", ""));
  assert.equal(rows[0].kind, "debit"); assert.equal(rows[1].kind, "credit"); assert.equal(rows[2].kind, "debit");
});

test("saved password lookup matches the bank loosely", () => {
  const map = { HDFC: "x1", "ICICI Bank": "x2" };
  assert.deepEqual(passwordsFor(map, "HDFC Bank ·1234"), ["x1"]);
  assert.deepEqual(passwordsFor(map, "Hdfc Bank"), ["x1"]);
  assert.deepEqual(passwordsFor(map, "RBL Bank"), []);
});

test("card statement: bill payments are transfers, other credits are refunds", () => {
  assert.equal(classifyCardCredit("PAYMENT RECEIVED - THANK YOU").kind, "transfer");
  assert.equal(classifyCardCredit("UPI PAYMENT RECEIVED MYCARD").category, "Credit card payment");
  assert.equal(classifyCardCredit("AMAZON REFUND").kind, "refund");
});

test("statement rows that match an existing card alert are dropped one-to-one", () => {
  const existing = [{ occurred_at: "2026-10-15T06:30:00Z", amount: 1234.56, kind: "debit" }];
  const incoming = [
    { date: "2026-10-15T06:30:00Z", amount: 1234.56, kind: "debit" as const }, // same payment as the alert
    { date: "2026-10-15T06:30:00Z", amount: 1234.56, kind: "debit" as const }, // a second identical purchase is genuinely new
    { date: "2026-10-16T06:30:00Z", amount: 320, kind: "debit" as const },
  ];
  const { keep, dropped } = dropNearDuplicates(incoming, existing);
  assert.equal(dropped, 1); assert.equal(keep.length, 2);
});

test("Kotak-style: (Dr)/(Cr) markers and 'DD Mon YYYY' dates", () => {
  const text = `Kotak Mahindra Bank
Account No. 1234567890
Opening Balance 10,000.00(Cr)
Date Narration Chq/Ref No Withdrawal(Dr)/Deposit(Cr) Balance
01 Oct 2026 UPI/SWIGGY/612345678901/Payment 450.00(Dr) 9,550.00(Cr)
02 Oct 2026 NEFT-ACME CORP-SALARY 85,000.00(Cr) 94,550.00(Cr)
03 Oct 2026 ATM WDL CASH 5,000.00(Dr) 89,550.00(Cr)`;
  const { rows, last4 } = parseBankStatementText(text);
  assert.equal(last4, "7890"); assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.kind), ["debit", "credit", "debit"]);
  assert.deepEqual(rows.map((r) => r.amount), [450, 85000, 5000]);
  assert.equal(rows[0].date.slice(0, 10), "2026-10-01");
});

test("reconcile: ref match, amount/date match, missing lines, live-only items", () => {
  const row = (fp: string, day: string, amount: number, kind = "debit") => ({ occurred_at: `${day}T06:30:00Z`, amount, kind, fingerprint: fp });
  const existing = [
    { id: "a", fingerprint: "ref-1", occurred_at: "2026-10-01T06:30:00Z", amount: 450, kind: "debit" },   // UPI alert, same RRN as statement line 1
    { id: "b", fingerprint: "msg-2", occurred_at: "2026-10-03T06:30:00Z", amount: 1234.56, kind: "debit" }, // card alert, no reference
    { id: "c", fingerprint: "msg-3", occurred_at: "2026-10-09T06:30:00Z", amount: 999, kind: "debit" },     // live item the statement lacks
  ];
  const stmt = [row("ref-1", "2026-10-01", 450), row("x", "2026-10-03", 1234.56), row("y", "2026-10-05", 320), row("z", "2026-10-06", 85000, "credit")];
  const r = reconcileRows(stmt, existing);
  assert.equal(r.matched, 2); assert.equal(r.matchedDebit, 1684.56);
  assert.deepEqual(r.keep.map((k) => k.fingerprint), ["y", "z"]);          // what live capture missed
  assert.equal(r.liveOnly, 1); assert.equal(r.liveOnlyDebit, 999);
});

test("Bank of Maharashtra-style: serial number before the date, Cr suffix on balance", () => {
  const text = `Bank of Maharashtra
Account Number 20123456789
Opening Balance 10,000.00 Cr
Sr No Date Particulars Chq No Withdrawals Deposits Balance
1 01/10/2026 UPI/612345678901/Swiggy 450.00 9,550.00 Cr
2 02/10/2026 NEFT/ACME CORP 85,000.00 94,550.00 Cr`;
  const { rows } = parseBankStatementText(text);
  assert.equal(rows.length, 2); assert.deepEqual(rows.map((r) => r.kind), ["debit", "credit"]); assert.deepEqual(rows.map((r) => r.amount), [450, 85000]);
});
