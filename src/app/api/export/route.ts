import { NextRequest, NextResponse } from "next/server";
import { getCtx, loadRows } from "@/lib/server-data";
import { applyFilters, parseFilters } from "@/lib/filters";
import { bankOf, isIn, isLive, isOut, istDay } from "@/lib/analytics";

export const dynamic = "force-dynamic";
// Neutralise spreadsheet formula injection from merchant text, then CSV-quote.
const cell = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const line = (a: unknown[]) => a.map(cell).join(",");

/** ?kind=transactions|summary plus the same filters as the dashboard (range/from/to/bank/cat/dir/q). */
export async function GET(req: NextRequest) {
  const c = await getCtx(); if (!c?.wsId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const sp = Object.fromEntries(req.nextUrl.searchParams);
  const rows = applyFilters(await loadRows(c.db, c.wsId), parseFilters(sp));
  const out: string[] = [];
  const stamp = istDay(new Date());
  if (sp.kind === "summary") {
    const map = new Map<string, { spent: number; received: number; count: number }>();
    for (const t of rows.filter(isLive).filter((t) => isOut(t) || isIn(t))) {
      const k = `${bankOf(t)}|${t.category}`; const v = map.get(k) ?? { spent: 0, received: 0, count: 0 };
      if (isOut(t)) v.spent += Number(t.amount); else v.received += Number(t.amount); v.count++; map.set(k, v);
    }
    out.push(line(["Bank", "Category", "Transactions", "Spent (INR)", "Received (INR)"]));
    for (const [k, v] of [...map].sort((a, b) => b[1].spent - a[1].spent)) { const [bank, cat] = k.split("|"); out.push(line([bank, cat, v.count, v.spent.toFixed(2), v.received.toFixed(2)])); }
  } else {
    out.push(line(["Date", "Merchant", "Category", "Bank", "Account", "Type", "Direction", "Amount (INR)", "Status", "Details"]));
    for (const t of rows) out.push(line([istDay(t.occurred_at), t.merchant, t.category, bankOf(t), t.account_label ?? "", t.kind, isOut(t) ? "out" : isIn(t) ? "in" : "-", Number(t.amount).toFixed(2), t.status, t.description ?? ""]));
  }
  return new NextResponse("﻿" + out.join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="vaultmail-${sp.kind === "summary" ? "summary" : "transactions"}-${stamp}.csv"`, "cache-control": "no-store" } });
}
