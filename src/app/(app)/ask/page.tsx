import Link from "next/link";
import { KeyRound } from "lucide-react";
import { loadAi } from "@/lib/ai";
import { pageData } from "@/lib/page-data";
import AskChat from "../../_components/ask-chat";

export default async function Ask({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { c, banks } = await pageData(searchParams);
  const ai = c.wsId ? await loadAi(c.db, c.wsId) : null;
  const bank = banks.find((b) => b !== "Other") ?? "my bank";
  const suggestions = [
    "How much did I spend this month and on what?", "How much money came in vs went out in the last 30 days?", `Which bank did I use the most, and how much did I spend from ${bank}?`,
    "What were my 5 biggest payments this month?", "How much did I spend on fuel and food in October?", "Which days did I spend the most?",
  ];
  return (
    <>
      <div className="page-head"><div><h1 className="title">Ask AI</h1><p className="subtitle">Ask in plain English — where you spent, what came in, what went out. Powered by your own Claude API key.</p></div></div>
      {ai ? <AskChat suggestions={suggestions} initial={(await searchParams).q} /> : (
        <section className="card empty">
          <div className="kpi-ico brand" style={{ margin: "0 auto 12px", width: 44, height: 44, borderRadius: 14 }}><KeyRound size={22} /></div>
          <h3 style={{ justifyContent: "center" }}>Connect your Claude API key to start</h3>
          <p className="hint" style={{ margin: "6px auto 16px", maxWidth: 440 }}>Your key stays encrypted on the server. Questions are answered from your transactions, never guessed.</p>
          <Link className="btn" href="/settings#ai">Add API key</Link>
        </section>
      )}
    </>
  );
}
