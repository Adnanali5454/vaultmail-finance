// Pure helper (no server imports) so it can be unit-tested.
const norm = (s: string) => s.toLowerCase().replace(/\bbank\b/g, "").replace(/[^a-z0-9]/g, "");
/** Passwords whose bank key matches this sender/label (e.g. key "HDFC" matches "HDFC Bank ·1234"). */
export function passwordsFor(map: Record<string, string>, bank: string): string[] {
  const b = norm(bank);
  return Object.entries(map).filter(([k]) => { const key = norm(k); return key && b && (b.includes(key) || key.includes(b)); }).map(([, v]) => v);
}


/** The saved password plus its lower/upper-case forms (banks differ on case between statement formats). Order: as saved first. */
export function passwordVariants(passwords: string[]): string[] {
  return [...new Set(passwords.flatMap((p) => [p, p.toLowerCase(), p.toUpperCase()]).filter(Boolean))];
}
