// Foreign amounts are converted to INR when ingested, using the rate for the transaction date.
const cache = new Map<string, number>();
// Last-resort approximations if both rate providers are unreachable (flagged "approx" in the description).
const FALLBACK: Record<string, number> = { USD: 84, EUR: 91, GBP: 107, AED: 22.9, SGD: 63, CAD: 61, AUD: 55, JPY: 0.56 };

export type Converted = { inr: number; rate: number; approx: boolean };

async function fetchJson(url: string) {
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

/** INR per 1 unit of `currency` on `isoDate` (nearest earlier business day for historical dates). */
export async function inrRate(currency: string, isoDate: string): Promise<{ rate: number; approx: boolean }> {
  const cur = currency.toUpperCase();
  if (cur === "INR") return { rate: 1, approx: false };
  const day = isoDate.slice(0, 10);
  const key = `${cur}|${day}`;
  const hit = cache.get(key);
  if (hit) return { rate: hit, approx: false };
  const today = new Date().toISOString().slice(0, 10);
  try {
    // ECB-backed historical rates (free, no key).
    const j = await fetchJson(`https://api.frankfurter.app/${day > today ? "latest" : day}?from=${cur}&to=INR`);
    const r = Number(j?.rates?.INR); if (r > 0) { cache.set(key, r); return { rate: r, approx: false }; }
  } catch { /* try the next provider */ }
  try {
    const j = await fetchJson(`https://open.er-api.com/v6/latest/${cur}`);
    const r = Number(j?.rates?.INR); if (r > 0) { cache.set(key, r); return { rate: r, approx: false }; }
  } catch { /* fall through */ }
  return { rate: FALLBACK[cur] ?? 1, approx: true };
}

export async function toInr(amount: number, currency: string, isoDate: string): Promise<Converted> {
  const { rate, approx } = await inrRate(currency, isoDate);
  return { inr: Math.round(amount * rate * 100) / 100, rate, approx };
}

export const fxNote = (amount: number, currency: string, c: Converted) =>
  `${currency} ${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} @ ₹${c.rate.toFixed(2)}${c.approx ? " (approx.)" : ""}`;
