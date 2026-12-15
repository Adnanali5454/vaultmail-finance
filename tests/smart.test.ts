import { test } from "node:test";
import assert from "node:assert/strict";
import { forecast, budgetStatus, suggestBudgets, subscriptions, anomalies } from "../src/lib/smart.ts";
import type { Tx } from "../src/lib/analytics.ts";

let n = 0;
const tx = (merchant: string, amount: number, day: string, category = "Food", kind = "debit"): Tx =>
  ({ id: `t${++n}`, merchant, amount, currency: "INR", kind, category, occurred_at: `${day}T06:00:00Z`, status: "confirmed", confidence: 1 });
const NOW = new Date("2026-11-15T10:00:00Z"); // mid-November (IST)

test("forecast blends history and pace; excludes ignored/duplicates and credits", () => {
  const rows = [
    ...["2026-08", "2026-09", "2026-10"].flatMap((m) => [tx("A", 15000, `${m}-05`), tx("B", 15000, `${m}-20`)]), // 30k/month history
    tx("Shop", 10000, "2026-11-03"), tx("Shop", 5000, "2026-11-10"),
    { ...tx("Dup", 99999, "2026-11-11"), status: "duplicate" }, tx("Salary", 90000, "2026-11-01", "Income", "credit"),
  ];
  const f = forecast(rows, NOW);
  assert.equal(f.spent, 15000);
  assert.equal(Math.round(f.avgPrev), 30000);
  assert.ok(f.projected > 15000 && f.projected < 35000, `projected ${f.projected}`);
  assert.ok(f.low < f.projected && f.high > f.projected);
  assert.equal(f.daysLeft, 15);
});

test("forecast with no history uses pace", () => {
  const f = forecast([tx("Shop", 1500, "2026-11-05")], NOW);
  assert.equal(f.basis, "pace"); assert.equal(Math.round(f.projected), 3000);
});

test("budget levels", () => {
  const rows = [tx("Zomato", 9000, "2026-11-04", "Food"), tx("Uber", 500, "2026-11-04", "Travel"), tx("Mall", 1200, "2026-11-08", "Shopping")];
  const s = budgetStatus(rows, [{ category: "Food", amount: 8000 }, { category: "Travel", amount: 5000 }, { category: "Shopping", amount: 1500 }], NOW);
  const by = Object.fromEntries(s.map((x) => [x.category, x]));
  assert.equal(by.Food.level, "over"); assert.equal(by.Travel.level, "ok"); assert.equal(by.Shopping.level, "projected-over"); // 80% used with half the month left
  assert.equal(budgetStatus([tx("Mall", 1200, "2026-11-15", "Shopping")], [{ category: "Shopping", amount: 1500 }], new Date("2026-11-30T10:00:00Z"))[0].level, "warn");
  assert.equal(s[0].category, "Food"); // sorted by usage
});

test("suggestBudgets rounds up the recent average", () => {
  const rows = [tx("A", 1200, "2026-09-05"), tx("A", 1300, "2026-10-05"), tx("Tiny", 100, "2026-10-06", "Misc")];
  const b = suggestBudgets(rows, NOW);
  assert.deepEqual(b, [{ category: "Food", amount: 1500 }]);
});

test("subscriptions: monthly rhythm, price change, stopped ones dropped", () => {
  const rows = [
    tx("Netflix", 499, "2026-08-12", "Entertainment"), tx("Netflix", 499, "2026-09-12", "Entertainment"), tx("Netflix", 499, "2026-10-12", "Entertainment"), tx("Netflix", 649, "2026-11-12", "Entertainment"),
    tx("OldGym", 1500, "2026-01-03"), tx("OldGym", 1500, "2026-02-03"), tx("OldGym", 1500, "2026-03-03"), // stopped
    tx("Swiggy", 250, "2026-10-01"), tx("Swiggy", 640, "2026-10-09"), tx("Swiggy", 120, "2026-11-02"), // irregular
  ];
  const s = subscriptions(rows, NOW);
  assert.equal(s.length, 1);
  assert.equal(s[0].merchant, "Netflix"); assert.equal(s[0].cadence, "monthly");
  assert.deepEqual(s[0].priceChange, { from: 499, to: 649 });
  assert.equal(s[0].nextDate, "2026-12-12");
  assert.equal(Math.round(s[0].perYear), Math.round(649 * 365 / 30));
});

test("anomalies: large vs usual, double charge, and nothing for normal activity", () => {
  const hist = [tx("Cafe", 300, "2026-10-01"), tx("Cafe", 350, "2026-10-08"), tx("Cafe", 280, "2026-10-15")];
  const big = tx("Cafe", 6000, "2026-11-14"), d1 = tx("Pizza", 899, "2026-11-13"), d2 = tx("Pizza", 899, "2026-11-14");
  const a = anomalies([...hist, big, d1, d2, tx("Cafe", 320, "2026-11-12")], NOW);
  assert.ok(a.some((x) => x.type === "large" && x.txId === big.id && x.severity === "high"));
  assert.ok(a.some((x) => x.type === "duplicate" && x.txId === d2.id));
  assert.ok(!a.some((x) => x.detail.includes("320")));
  assert.equal(anomalies(hist, NOW).length, 0);
});

import { senderInfo } from "../src/lib/senders.ts";
import { mailQuery, SYNC_FROM } from "../src/lib/sync-window.ts";
test("HDFC statement mail from *.bank.in gets the proper bank name", () => {
  assert.equal(senderInfo("HDFC Bank Cards <Emailstatements.cards@hdfcbank.bank.in>").name, "HDFC Bank");
  assert.equal(senderInfo("HDFC Bank Smart Statement <hdfcbanksmartstatement@hdfcbank.bank.in>").name, "HDFC Bank");
  assert.equal(senderInfo("x@somenewbank.bank.in").name, "Somenewbank Bank");
});
test("backfill query starts at 1 Jan 2026 and routine runs look back days", () => {
  assert.equal(SYNC_FROM, "2026/01/01");
  assert.ok(mailQuery(null, []).startsWith("after:2026/01/01 from:("));
  assert.ok(mailQuery(10, []).startsWith("newer_than:10d "));
});

import { statementLinkFromHtml, urlAllowed, findBrowser } from "../src/lib/smartstatement.ts";
test("SmartStatement link is found by its button text; other links ignored", () => {
  const html = `<a href="https://x.example/unsub">Unsubscribe</a><a href="https://smartstatements.hdfc.bank.in/HDFCRestFulService/GetStatement.jsp?a=1&amp;b=2" style="x"><span>View your SmartStatement</span></a>`;
  assert.equal(statementLinkFromHtml([html]), "https://smartstatements.hdfc.bank.in/HDFCRestFulService/GetStatement.jsp?a=1&b=2");
  assert.equal(statementLinkFromHtml(["<a href='https://a.b/c'>Click here</a>"]), null);
});
test("only https bank domains may be opened", () => {
  assert.ok(urlAllowed("https://smartstatements.hdfc.bank.in/x?y=1"));
  assert.ok(!urlAllowed("http://smartstatements.hdfc.bank.in/x"));
  assert.ok(!urlAllowed("https://evil.example.com/hdfc.bank.in"));
  assert.ok(!urlAllowed("https://hdfc.bank.in.evil.com/"));
  assert.ok(!urlAllowed("not a url"));
});
test("browser lookup honours CHROME_PATH", () => {
  assert.equal(findBrowser({ CHROME_PATH: process.execPath }), process.execPath);
});

import { passwordVariants } from "../src/lib/password-match.ts";
test("password variants keep the saved form first and add case forms once", () => {
  assert.deepEqual(passwordVariants(["Abcd0101"]), ["Abcd0101", "abcd0101", "ABCD0101"]);
  assert.deepEqual(passwordVariants(["1234"]), ["1234"]);
  assert.deepEqual(passwordVariants([]), []);
});
