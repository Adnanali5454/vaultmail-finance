import { formatMoney } from "@/lib/analytics";

/** Tiny trend line for KPI cards (pure SVG, server-rendered). */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const w = 120, h = 44, max = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - (v / max) * (h - 10)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <defs><linearGradient id={"sp" + color.slice(1)} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".28" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#sp${color.slice(1)})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Horizontal bars with labels and amounts. */
export function BarList({ items, color, max, unit = "money" }: { items: Array<{ name: string; value: number; sub?: string; color?: string }>; color?: string; max?: number; unit?: "money" | "count" }) {
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  if (!items.length) return <div className="empty">Nothing to show yet.</div>;
  return (
    <div className="barlist">
      {items.map((i) => (
        <div className="bar-row" key={i.name}>
          <div className="lab"><span>{i.name}</span>{i.sub && <small>{i.sub}</small>}</div>
          <b>{unit === "count" ? i.value.toLocaleString("en-IN") : formatMoney(i.value)}</b>
          <div className="track"><div className="fill" style={{ width: `${Math.max(2, (i.value / top) * 100)}%`, background: i.color ?? color ?? "var(--brand)" }} /></div>
        </div>
      ))}
    </div>
  );
}

const IST = 5.5 * 3600e3;

/** GitHub-style calendar: one square per day, darker = more spent. Answers "which days did I spend?" at a glance. */
export function SpendCalendar({ daily, today, weeks = 26 }: { daily: Record<string, number>; today: string; weeks?: number }) {
  const end = Date.parse(today + "T12:00:00Z");
  const dow = new Date(end).getUTCDay(); // 0 = Sun
  const start = end - ((weeks - 1) * 7 + dow) * 864e5;
  const cells: Array<{ x: number; y: number; d: string; v: number }> = [];
  for (let i = 0; i <= (weeks - 1) * 7 + dow; i++) { const ms = start + i * 864e5; const d = new Date(ms).toISOString().slice(0, 10); cells.push({ x: Math.floor(i / 7), y: i % 7, d, v: daily[d] ?? 0 }); }
  const max = Math.max(...Object.values(daily), 1);
  const shade = (v: number) => (v <= 0 ? "var(--surface-2)" : `color-mix(in srgb, var(--brand) ${Math.round(22 + Math.pow(v / max, 0.6) * 78)}%, var(--surface-2))`);
  const S = 15, G = 3, W = weeks * (S + G) + 26;
  const months: Array<{ x: number; label: string }> = []; let last = "";
  for (const c of cells) if (c.y === 0) { const m = new Date(c.d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }); if (m !== last) { months.push({ x: c.x, label: m }); last = m; } }
  return (
    <div className="heat">
      <svg viewBox={`0 0 ${W} ${7 * (S + G) + 20}`} role="img" aria-label="Daily spending calendar">
        {months.map((m) => <text key={m.x + m.label} x={26 + m.x * (S + G)} y="10" fontSize="10" fill="var(--faint)">{m.label}</text>)}
        {["Mon", "Wed", "Fri"].map((l, i) => <text key={l} x="0" y={20 + (i * 2 + 1) * (S + G) + 11} fontSize="9.5" fill="var(--faint)">{l}</text>)}
        {cells.map((c) => (
          <rect key={c.d} x={26 + c.x * (S + G)} y={18 + c.y * (S + G)} width={S} height={S} rx="4" fill={shade(c.v)}>
            <title>{`${new Date(c.d + "T12:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}: ${c.v ? formatMoney(c.v) : "no spending"}`}</title>
          </rect>
        ))}
      </svg>
      <div className="heat-legend">Less {[0, 0.2, 0.45, 0.7, 1].map((p) => <i key={p} style={{ background: shade(p * max) }} />)} More</div>
    </div>
  );
}
