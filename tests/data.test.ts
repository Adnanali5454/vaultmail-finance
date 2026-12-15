import { test } from "node:test";
import assert from "node:assert/strict";
import { summarise, bankOf, insights, upcomingDues, type Tx } from "../src/lib/analytics.ts";
import { parseFilters, applyFilters, rangeDates } from "../src/lib/filters.ts";
import { parseStatementCsv, merchantFromNarration, parseDateCell } from "../src/lib/csv-import.ts";
import { runQuery } from "../src/lib/query-tool.ts";

const mk = (i: number, merchant: string, amount: number, kind: string, category: string, day: string, label: string | null, status = "confirmed"): Tx =>
  ({ id: String(i), merchant, amount, currency: "INR", kind, category, status, confidence: 0.9, occurred_at: `${day}T12:00:00+05:30`, account_label: label, description: null });

const rows: Tx[] = [
  mk(1, "City Petroleum", 2000, "debit", "Fuel", "2026-10-12", "RBL Bank ·4321"),
  mk(2, "Third Wave Coffee", 300, "debit", "Food & dining", "2026-10-14", "RBL Bank ·4321"),
  mk(3, "Swiggy", 450, "debit", "Food & dining", "2026-11-02", "HDFC Bank ·1234"),
  mk(4, "Acme Corp", 85000, "credit", "Income", "2026-11-01", "HDFC Bank ·1234"),
  mk(5, "Rbl Bank credit card", 12345, "transfer", "Credit card payment", "2026-11-01", "RBL Bank ·21"),
  mk(6, "Old", 999, "debit", "Shopping", "2026-11-03", "HDFC Bank ·1234", "ignored"),
];

test("bank-wise summary", () => {
  const s = summarise(rows, new Date("2026-11-09T10:00:00Z"));
  assert.equal(s.spend, 2750); assert.equal(s.income, 85000);               // transfer + ignored excluded
  assert.deepEqual(s.banks.map((b) => b.bank), ["RBL Bank", "HDFC Bank"]); // ordered by spend
  const rbl = s.banks.find((b) => b.bank === "RBL Bank")!;
  assert.equal(rbl.spent, 2300); assert.equal(rbl.topCategory, "Fuel"); assert.equal(rbl.cards[0].label, "RBL Bank ·4321");
  assert.ok(insights(s).some((i) => i.includes("RBL Bank accounts for")));
  assert.equal(bankOf({ account_label: null }), "Other");
});

test("filters: date, bank, tag, direction, search", () => {
  const f = (sp: Record<string, string>) => applyFilters(rows, parseFilters(sp, new Date("2026-11-09T10:00:00Z")));
  assert.equal(f({ from: "2026-11-01", to: "2026-11-30" }).length, 4);
  assert.equal(f({ range: "all", bank: "RBL Bank", dir: "out" }).length, 2);
  assert.equal(f({ range: "all", cat: "Food & dining" }).length, 2);
  assert.equal(f({ range: "all", q: "swiggy" }).length, 1);
  assert.deepEqual(rangeDates("lastmonth", new Date("2026-11-09T10:00:00Z")), { from: "2026-10-01", to: "2026-10-31" });
  assert.equal(parseFilters({}, new Date("2026-11-09T10:00:00Z")).range, "30d");
});

test("CSV statement import: debit/credit columns, UPI narrations, Indian number format", () => {
  const csv = `Account Statement\nDate,Narration,Chq/Ref No,Withdrawal Amt.,Deposit Amt.,Balance\n05/11/26,UPI-SWIGGY-swiggy@icici-ICIC0000-612345678901-UPI,612345678901,"1,450.50",,10000\n06/11/26,NEFT-ACME CORP-SALARY,N123,,"85,000.00",95000\nTotal,,,,,`;
  const r = parseStatementCsv(csv);
  assert.equal(r.headerFound, true); assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].amount, 1450.5); assert.equal(r.rows[0].kind, "debit"); assert.equal(r.rows[0].merchant, "Swiggy"); assert.equal(r.rows[0].category, "Food & dining");
  assert.equal(r.rows[1].kind, "credit"); assert.equal(r.rows[1].amount, 85000);
  assert.equal(parseDateCell("05-Nov-2026")?.slice(0, 10), "2026-11-05");
  assert.equal(merchantFromNarration("UPI/612345678901/DR/ZOMATO/yesb/zomato@yesb"), "Zomato");
});

test("CSV with single Amount + Dr/Cr column", () => {
  const r = parseStatementCsv("Date,Description,Amount,Dr/Cr\n2026-11-01,POS 1234 THIRD WAVE COFFEE,278.99,DR\n2026-11-02,REFUND,100,CR");
  assert.equal(r.rows.length, 2); assert.equal(r.rows[0].kind, "debit"); assert.equal(r.rows[1].kind, "credit");
});

test("AI query tool: totals, grouping, direction", () => {
  const q = runQuery(rows, { direction: "out", group_by: "category", from: "2026-10-01", to: "2026-10-31" }) as { total_inr: number; groups: Array<{ key: string; total_inr: number }> };
  assert.equal(q.total_inr, 2300); assert.equal(q.groups[0].key, "Fuel");
  const i = runQuery(rows, { direction: "in" }) as { inflow_inr: number; count: number };
  assert.equal(i.inflow_inr, 85000); assert.equal(i.count, 1);
  const b = runQuery(rows, { direction: "out", bank: "hdfc", group_by: "none" }) as { count: number; transactions: Array<{ bank: string }> };
  assert.equal(b.count, 1); assert.equal(b.transactions[0].bank, "HDFC Bank");
  assert.deepEqual(upcomingDues(rows, "2026-11-09"), []);
});
