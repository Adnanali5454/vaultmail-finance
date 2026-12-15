"use client";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/analytics";
import { categoryColor } from "@/lib/theme";

const tip = { background: "#0d1224", border: "1px solid var(--border)", borderRadius: 12, fontSize: 12.5, color: "var(--text)", boxShadow: "0 8px 24px rgba(0,0,0,.12)" };
const tick = { fill: "var(--faint)", fontSize: 11.5 };

export function CashflowChart({ data }: { data: Array<{ month: string; spend: number; income: number }> }) {
  const rows = data.map((d) => ({ ...d, label: new Date(d.month + "-01T12:00:00Z").toLocaleDateString("en-IN", { month: "short", year: data.length > 6 ? "2-digit" : undefined }) }));
  return (
    <div className="chart" role="img" aria-label="Monthly money in and out">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="gOut" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff5d8f" stopOpacity={0.35} /><stop offset="100%" stopColor="#ff5d8f" stopOpacity={0} /></linearGradient>
            <linearGradient id="gIn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2ef2c3" stopOpacity={0.35} /><stop offset="100%" stopColor="#2ef2c3" stopOpacity={0} /></linearGradient>
          </defs>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={false} />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={56} tickFormatter={(v) => formatMoney(Number(v), "INR", true)} />
          <Tooltip contentStyle={tip} formatter={(v, n) => [formatMoney(Number(v)), n === "income" ? "Money in" : "Money out"]} />
          <Area type="monotone" dataKey="income" stroke="#2ef2c3" strokeWidth={2.5} fill="url(#gIn)" isAnimationActive={false} />
          <Area type="monotone" dataKey="spend" stroke="#ff5d8f" strokeWidth={2.5} fill="url(#gOut)" isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CategoryDonut({ data }: { data: Array<{ name: string; value: number }> }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  if (!total) return <div className="empty">No spending in this view yet.</div>;
  return (
    <div className="donut">
      <div className="donut-wrap" role="img" aria-label="Spending by category">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="64%" outerRadius="100%" paddingAngle={2} stroke="none" isAnimationActive={false}>
              {data.map((d) => <Cell key={d.name} fill={categoryColor(d.name)} />)}
            </Pie>
            <Tooltip contentStyle={tip} formatter={(v) => formatMoney(Number(v))} />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center"><b>{formatMoney(total, "INR", true)}</b><small>total spent</small></div>
      </div>
      <div className="barlist">
        {data.slice(0, 7).map((d) => (
          <div className="bar-row" key={d.name}>
            <div className="lab"><i className="dot" style={{ background: categoryColor(d.name) }} /><span>{d.name}</span><small>{Math.round((d.value / total) * 100)}%</small></div>
            <b>{formatMoney(d.value)}</b>
            <div className="track"><div className="fill" style={{ width: `${(d.value / total) * 100}%`, background: categoryColor(d.name) }} /></div>
          </div>
        ))}
      </div>
    </div>
  );
}
