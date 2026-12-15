import { redirect } from "next/navigation";
import { getCtx, loadRows } from "@/lib/server-data";
import { applyFilters, parseFilters } from "@/lib/filters";
import { bankOf, summarise } from "@/lib/analytics";

export type SP = Promise<Record<string, string | string[] | undefined>>;

/** Everything a data page needs: the user, all rows, the filtered rows, filter options and the summary of the filtered view. */
export async function pageData(searchParams: SP) {
  const c = await getCtx();
  if (!c) redirect("/login");
  const all = c.wsId ? await loadRows(c.db, c.wsId) : [];
  const filters = parseFilters(await searchParams);
  const rows = applyFilters(all, filters);
  return {
    c, all, rows, filters, summary: summarise(rows),
    banks: [...new Set(all.map(bankOf))].sort(), categories: [...new Set(all.map((t) => t.category))].filter((x) => x !== "Statement").sort(),
  };
}
