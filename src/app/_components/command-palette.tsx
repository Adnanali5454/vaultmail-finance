"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Command } from "cmdk";
import { CalendarRange, CornerDownLeft, RefreshCw, Search, Sparkles, Tag } from "lucide-react";
import { CATEGORIES } from "@/lib/categorize";
import { RANGES } from "@/lib/filters";

const PAGES: Array<[string, string]> = [["/", "Overview"], ["/banks", "Banks"], ["/transactions", "Transactions"], ["/tags", "Tags"], ["/reconcile", "Reconcile"], ["/ask", "Ask AI"], ["/reports", "Reports & import"], ["/settings", "Settings"]];
const DATA_PAGES = ["/", "/banks", "/transactions", "/tags", "/reports"];

/** ⌘K / Ctrl+K: jump anywhere, change the date range, open a tag, ask the AI, or sync — without touching the mouse. */
export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const router = useRouter(); const path = usePathname();
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); } };
    const o = () => setOpen(true);
    window.addEventListener("keydown", k); window.addEventListener("vm-palette", o);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener("vm-palette", o); };
  }, []);
  const go = (url: string) => { setOpen(false); setQ(""); router.push(url); };
  const here = DATA_PAGES.includes(path) ? path : "/";
  return (
    <Command.Dialog open={open} onOpenChange={setOpen} label="Command menu" shouldFilter>
      <Command.Input value={q} onValueChange={setQ} placeholder="Jump to a page, tag, date range… or ask a question" />
      <Command.List>
        <Command.Empty>Nothing matches. Press Enter on “Ask AI” to ask it instead.</Command.Empty>
        {q.trim().length > 2 && <Command.Group heading="Ask"><Command.Item value={`ask ${q}`} onSelect={() => go(`/ask?q=${encodeURIComponent(q.trim())}`)}><Sparkles size={16} /> Ask AI: “{q.trim()}”<CornerDownLeft size={14} style={{ marginLeft: "auto", opacity: .5 }} /></Command.Item></Command.Group>}
        <Command.Group heading="Go to">{PAGES.map(([h, l]) => <Command.Item key={h} value={`go ${l}`} onSelect={() => go(h)}><Search size={16} /> {l}</Command.Item>)}</Command.Group>
        <Command.Group heading="Date range">{RANGES.map(([k, l]) => <Command.Item key={k} value={`range ${l}`} onSelect={() => go(`${here}?range=${k}`)}><CalendarRange size={16} /> {l}</Command.Item>)}</Command.Group>
        <Command.Group heading="Show a tag">{CATEGORIES.filter((c) => !["Statement", "Credit card payment"].includes(c)).map((c) => <Command.Item key={c} value={`tag ${c}`} onSelect={() => go(`/transactions?range=all&cat=${encodeURIComponent(c)}`)}><Tag size={16} /> {c}</Command.Item>)}</Command.Group>
        <Command.Group heading="Actions"><Command.Item value="sync now refresh" onSelect={() => { setOpen(false); window.dispatchEvent(new Event("vm-sync")); }}><RefreshCw size={16} /> Sync inboxes now</Command.Item></Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
