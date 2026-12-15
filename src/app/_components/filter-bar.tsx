"use client";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useState } from "react";
import { Search } from "lucide-react";
import { filterQuery, RANGES, type Filters } from "@/lib/filters";

/** Date / bank / tag / direction / search filters. State lives in the URL so views are shareable and exportable. */
export default function FilterBar({ filters, banks, categories, count, hideDir = false }: { filters: Filters; banks: string[]; categories: string[]; count: number; hideDir?: boolean }) {
  const router = useRouter(); const path = usePathname();
  const [q, setQ] = useState(filters.q ?? "");
  const go = (o: Partial<Filters>) => router.push(`${path}?${filterQuery(filters, o)}`);
  const scope = [
    filters.range === "custom" ? `${filters.from ?? "start"} → ${filters.to ?? "today"}` : RANGES.find(([k]) => k === filters.range)?.[1] ?? "",
    filters.bank, filters.cat, filters.dir !== "all" ? (filters.dir === "out" ? "money out" : "money in") : "", filters.q ? `“${filters.q}”` : "",
  ].filter(Boolean);
  const dirty = filters.bank || filters.cat || filters.dir !== "all" || filters.q || filters.range === "custom";
  return (
    <section className="card filters" aria-label="Filters">
      <div className="row between wrap gap">
        <div className="seg" role="group" aria-label="Date range">
          {RANGES.map(([k, label]) => <Link key={k} href={`${path}?${filterQuery(filters, { range: k, from: undefined, to: undefined })}`} className={filters.range === k ? "on" : ""} scroll={false}>{label}</Link>)}
        </div>
        <span className="scope"><b>{count.toLocaleString("en-IN")}</b> transactions · {scope.join(" · ")}</span>
      </div>
      <div className="ctrls">
        <label>From<input type="date" value={filters.from ?? ""} onChange={(e) => go({ range: "custom", from: e.target.value || undefined })} /></label>
        <label>To<input type="date" value={filters.to ?? ""} onChange={(e) => go({ range: "custom", to: e.target.value || undefined })} /></label>
        <label>Bank<select value={filters.bank ?? ""} onChange={(e) => go({ bank: e.target.value || undefined })}><option value="">All banks</option>{banks.map((b) => <option key={b}>{b}</option>)}</select></label>
        <label>Tag<select value={filters.cat ?? ""} onChange={(e) => go({ cat: e.target.value || undefined })}><option value="">All tags</option>{categories.map((c) => <option key={c}>{c}</option>)}</select></label>
        {!hideDir && <label>Direction<select value={filters.dir} onChange={(e) => go({ dir: e.target.value as Filters["dir"] })}><option value="all">In &amp; out</option><option value="out">Money out</option><option value="in">Money in</option></select></label>}
        <form onSubmit={(e) => { e.preventDefault(); go({ q: q.trim() || undefined }); }} style={{ alignSelf: "flex-end" }}>
          <label className="search" style={{ flexDirection: "row", textTransform: "none", letterSpacing: 0, fontWeight: 400 }}><Search size={14} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search merchant…" aria-label="Search" /></label>
        </form>
        {dirty && <Link className="btn ghost sm" style={{ alignSelf: "flex-end" }} href={`${path}?range=${filters.range === "custom" ? "30d" : filters.range}`}>Clear filters</Link>}
      </div>
    </section>
  );
}
