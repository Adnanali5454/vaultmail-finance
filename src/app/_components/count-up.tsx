"use client";
import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/analytics";

/** Money readout that rolls up to its value on load. SSR renders the final number, so it never flashes empty. */
export default function CountUp({ value, ms = 900 }: { value: number; ms?: number }) {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(value); return; }
    const from = value * 0.6, t0 = performance.now(); let raf = 0;
    const tick = (t: number) => { const p = Math.min(1, (t - t0) / ms); setV(from + (value - from) * (1 - Math.pow(1 - p, 3))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <>{formatMoney(v)}</>;
}
