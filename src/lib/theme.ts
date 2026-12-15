// Stable colours for categories and banks so the same thing is always the same colour everywhere.
const PALETTE = ["#6366f1", "#f59e0b", "#10b981", "#ef4444", "#06b6d4", "#a855f7", "#f97316", "#84cc16", "#ec4899", "#14b8a6", "#3b82f6", "#eab308"];
const CATEGORY: Record<string, string> = {
  "Food & dining": "#f97316", Groceries: "#84cc16", Fuel: "#ef4444", Transport: "#06b6d4", Travel: "#3b82f6", Shopping: "#ec4899",
  "Bills & utilities": "#eab308", "Subscriptions & software": "#a855f7", Entertainment: "#d946ef", Health: "#10b981", Education: "#0ea5e9",
  "Rent & housing": "#8b5cf6", Insurance: "#14b8a6", Investments: "#22c55e", "Taxes & government": "#64748b", "Fees & charges": "#f43f5e",
  "Cash withdrawal": "#78716c", "Personal transfer": "#6366f1", Income: "#16a34a", Refunds: "#2dd4bf", Uncategorized: "#94a3b8",
};
const BANK: Record<string, string> = { RBL: "#e11d48", HDFC: "#1d4ed8", ICICI: "#f97316", SBI: "#2563eb", Axis: "#9f1239", Kotak: "#dc2626", Yes: "#0284c7", IDFC: "#7c2d12", IndusInd: "#7f1d1d", Paytm: "#0ea5e9", PhonePe: "#6d28d9", Amex: "#2563eb", Other: "#94a3b8" };
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const categoryColor = (c: string) => CATEGORY[c] ?? PALETTE[hash(c) % PALETTE.length];
export const bankColor = (b: string) => BANK[Object.keys(BANK).find((k) => b.toLowerCase().startsWith(k.toLowerCase())) ?? ""] ?? PALETTE[hash(b) % PALETTE.length];
export const initials = (b: string) => b.replace(/\bbank\b/i, "").trim().slice(0, 2).toUpperCase() || "BK";
