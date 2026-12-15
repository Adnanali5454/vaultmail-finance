import { test } from "node:test";
import assert from "node:assert/strict";
import { extractTransaction } from "../src/lib/transaction-parser.ts";
import { senderInfo } from "../src/lib/senders.ts";
import { categorise, normaliseMerchant } from "../src/lib/categorize.ts";
import { htmlToText } from "../src/lib/email-text.ts";

// Synthetic samples that mirror the real RBL Bank formats (numbers/names are made up).
const RBL = "RBL Bank <RBLAlerts@rbl.bank.in>";

test("card spend alert: takes the spend, not the available limit", () => {
  const t = extractTransaction({ subject: "Alert: Your RBL Bank Credit Card has just been swiped", from: RBL,
    body: "INR1,234.56 spent at CITY PETROLEUM on RBL Bank credit card (4321) on 15-10-2026.AVL limit- INR8,000.00. Not you? Call 1800-000-0000 download app now" });
  assert.ok(t); assert.equal(t.amount, 1234.56); assert.equal(t.kind, "debit"); assert.equal(t.merchant, "City Petroleum");
  assert.equal(t.category, "Fuel"); assert.equal(t.autoConfirm, true); assert.match(t.accountLabel ?? "", /4321/);
  assert.equal(t.occurredAt?.slice(0, 10), "2026-10-15");
});

test("declined / PIN / switched-off alerts are never transactions", () => {
  assert.equal(extractTransaction({ subject: "Alert: transaction declined due to incorrect PIN", from: "alerts@notification.my.rbl.bank.in", body: "Hi, you have entered incorrect PIN for transaction of INR 3900.00 on your RBL Bank Credit Card (XX4321)." }), null);
  assert.equal(extractTransaction({ subject: "Alert: Your Credit Card is Switched off", from: "alerts@notification.my.rbl.bank.in", body: "Your Card is switched off for CONTACTLESS purchases. Hence, transaction of INR 2000.49 at SOME SHOP on your RBL Bank Credit Card (xx4321) was declined." }), null);
});

test("credit card bill payment is a transfer, not income", () => {
  const t = extractTransaction({ subject: "Thank you for making Payment on your RBL Bank Credit Card", from: RBL,
    body: "Dear Customer, A payment of Rs.12345.00 has been received towards your RBL Bank Credit Card ending with 21 on 01-11-2026 through UPI in MyCard App. Available Credit Limit on your Card is Rs. 18000.00. Payment reference no. : MYC00000000000000001" });
  assert.ok(t); assert.equal(t.kind, "transfer"); assert.equal(t.amount, 12345); assert.equal(t.category, "Credit card payment"); assert.equal(t.reference, "MYC00000000000000001");
});

test("e-statement records dues, not spend", () => {
  const t = extractTransaction({ subject: "IndianOil RBL Bank XTRA Credit Card E-statement dated 14-10-2026", from: "Statement of Account <statements@rbl.bank.in>",
    body: "Thank you for using RBL Bank Credit Card. You can now access the password protected e-statement for your RBL Bank Card number XXXX21. Total Amount Due ₹ 13579 Minimum Amount Due ₹ 680 Payment Due Date 03-11-2026" });
  assert.ok(t); assert.equal(t.type, "statement"); assert.equal(t.kind, "unknown"); assert.equal(t.amount, 13579); assert.equal(t.statement?.minDue, 680); assert.equal(t.statement?.dueDate, "2026-11-03");
});

test("bank marketing and service mail is ignored", () => {
  assert.equal(extractTransaction({ subject: "We have received your application for IndianOil Xtra RBL Bank Credit Card", from: "noreply-creditcards@rbl.bank.in", body: "Annual Fee: INR 1,500 + GST (1st Year). 8.5% value back. Quarterly Milestone of ₹75,000. Credit Limit ₹1 Lac" }), null);
  assert.equal(extractTransaction({ subject: "OTP to confirm your Communication e-mail ID", from: "alerts@axis.bank.in", body: "123456 is the OTP. credit card application." }), null);
  assert.equal(extractTransaction({ subject: "CKYC ID Update Notification", from: "ckycalerts@rbl.bank.in", body: "Your KYC record 50000000000001 has been updated." }), null);
  assert.equal(extractTransaction({ subject: "Pre-approved loan of Rs. 5,00,000 for you", from: "offers@hdfcbank.net", body: "Get Rs. 5,00,000 instantly. Offer valid till ..." }), null);
});

test("non-bank senders are never read, even with money words", () => {
  assert.equal(extractTransaction({ subject: "Flat ₹500 off — debited from nowhere", from: "Myntra <offers@myntra.com>", body: "Rs. 500 has been debited. Order now" }), null);
  assert.equal(extractTransaction({ subject: "Your Vercel invoice", from: "billing@vercel.com", body: "Total $20.00 paid" }), null);
});

test("UPI debit alert with VPA and reference", () => {
  const t = extractTransaction({ subject: "UPI transaction alert", from: "HDFC Bank InstaAlerts <alerts@hdfcbank.net>",
    body: "Rs. 450.00 has been debited from account XX1234 to VPA swiggy@icici SWIGGY on 05-11-26. Your UPI transaction reference number is 612345678901. Available balance Rs. 12,000.00" });
  assert.ok(t); assert.equal(t.amount, 450); assert.equal(t.kind, "debit"); assert.equal(t.vpa, "swiggy@icici"); assert.equal(t.reference, "612345678901");
  assert.equal(t.category, "Food & dining"); assert.equal(t.merchant, "Swiggy");
});

test("UPI credit and person-to-person tagging", () => {
  const c = extractTransaction({ subject: "Credit alert", from: "alerts@hdfcbank.net", body: "Your A/c XX1234 is credited with Rs. 85,000.00 on 01-11-2026 by VPA acme@okhdfcbank ACME CORP. UPI Ref No 600000000001." });
  assert.ok(c); assert.equal(c.kind, "credit"); assert.equal(c.amount, 85000);
  assert.equal(categorise({ merchant: "Ramesh Kumar", vpa: "9876543210@ybl", kind: "debit" }).category, "Personal transfer");
});

test("user rules override keywords", () => {
  assert.equal(categorise({ merchant: "Third Wave Coffee", kind: "debit" }).category, "Food & dining");
  assert.equal(categorise({ merchant: "Third Wave Coffee", kind: "debit", rules: [{ match_text: "third wave", category: "Entertainment" }] }).category, "Entertainment");
});

test("foreign-currency card spend keeps its currency for conversion", () => {
  const t = extractTransaction({ subject: "Alert: Your RBL Bank Credit Card has just been swiped", from: RBL, body: "USD 20.00 spent at OPENAI on RBL Bank credit card (4321) on 15-10-2026.AVL limit- INR8,000.00. Not you?" });
  assert.ok(t); assert.equal(t.currency, "USD"); assert.equal(t.amount, 20); assert.equal(t.category, "Subscriptions & software");
});

test("helpers", () => {
  assert.equal(senderInfo("RBL Bank <RBLAlerts@rbl.bank.in>").name, "Rbl Bank".replace("Rbl", "RBL"));
  assert.equal(senderInfo("x@notification.my.rbl.bank.in").ok, true);
  assert.equal(senderInfo("x@gmail.com").ok, false);
  assert.equal(normaliseMerchant("SUPERINTENDNT OF WORKS"), "Superintendnt of Works");
  assert.match(htmlToText("<td>Total</td><td>&#8377;1,299.00</td>"), /₹1,299\.00/);
});

test("Kotak / Bank of Maharashtra senders are recognised; unknown domains need approval", () => {
  assert.equal(senderInfo("Kotak Bank <alerts@kotak.bank.in>").name, "Kotak Bank");
  assert.equal(senderInfo("x@mahabank.co.in").name, "Bank of Maharashtra");
  assert.equal(senderInfo("alerts@newbank.example").ok, false);
  assert.equal(senderInfo("Newbank Alerts <alerts@newbank.example>", ["newbank.example"]).ok, true);
  const t = extractTransaction({ subject: "Transaction alert", from: "alerts@newbank.example", body: "Rs. 450.00 has been debited from your a/c XX1234 to VPA swiggy@icici SWIGGY on 05-11-26. UPI Ref 612345678901" }, [], ["newbank.example"]);
  assert.ok(t); assert.equal(t.amount, 450);
});

test("HDFC credit-card alert: merchant is after 'towards', not 'to inform you'", () => {
  const t = extractTransaction({ subject: "A payment was made using your Credit Card", from: "HDFC Bank <alerts@hdfcbank.bank.in>",
    body: "Dear Customer, Greetings from HDFC Bank. We would like to inform you that Rs. 2500.49 has been debited from your HDFC Bank Credit Card ending 9876 towards DMART AVENUE SUPERMART on 31 Oct, 2026 at 21:14:05." });
  assert.ok(t); assert.equal(t.amount, 2500.49); assert.equal(t.kind, "debit");
  assert.match(t.merchant, /dmart/i); assert.doesNotMatch(t.merchant, /inform/i);
});
