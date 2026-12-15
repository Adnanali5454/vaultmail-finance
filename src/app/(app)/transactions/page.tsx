import { formatMoney } from "@/lib/analytics";
import { pageData, type SP } from "@/lib/page-data";
import FilterBar from "../../_components/filter-bar";
import TransactionsTable from "../../_components/transactions-table";

export default async function Transactions({ searchParams }: { searchParams: SP }) {
  const { rows, filters, summary: s, banks, categories } = await pageData(searchParams);
  return (
    <>
      <div className="page-head">
        <div><h1 className="title">Transactions</h1><p className="subtitle">Every payment and credit, filterable by date, bank and tag. Change a tag once and the merchant is remembered.</p></div>
        <div className="row gap wrap" style={{ fontSize: 13 }}><span>Out <b className="neg">{formatMoney(s.spend)}</b></span><span>In <b className="pos">{formatMoney(s.income)}</b></span></div>
      </div>
      <FilterBar filters={filters} banks={banks} categories={categories} count={rows.length} />
      <TransactionsTable rows={rows} />
    </>
  );
}
