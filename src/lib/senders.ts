/** Only mail from banks / card issuers / UPI apps is ever read as financial data. Everything else is ignored. */
const EXACT_DOMAINS = [
  "hdfcbank.net", "hdfcbank.com", "icicibank.com", "sbi.co.in", "onlinesbi.com", "axisbank.com", "kotak.com", "kotakbank.com",
  "yesbank.in", "idfcfirstbank.com", "indusind.com", "indusindbank.com", "pnb.co.in", "bankofbaroda.com", "bankofbaroda.in",
  "canarabank.com", "unionbankofindia.co.in", "federalbank.co.in", "bandhanbank.com", "aubank.in", "csb.co.in", "rblbank.com",
  "americanexpress.com", "aexp.com", "hsbc.co.in", "sc.com", "citi.com", "citibank.co.in", "dbs.com", "idbibank.in",
  "paytm.com", "paytmbank.com", "phonepe.com", "npci.org.in", "bhimupi.org.in", "cred.club", "sliceit.com", "jupiter.money",
  "fi.money", "onecard.com", "slice.bank", "niyo.co", "freecharge.in", "mobikwik.com", "payzapp.in",
  "kotakbank.in", "kotak811.com", "mahabank.co.in", "bankofmaharashtra.in", "maharashtrabank.in",
];

const NAMES: Record<string, string> = { hdfcbank: "HDFC Bank", icicibank: "ICICI Bank", sbi: "SBI", onlinesbi: "SBI", axisbank: "Axis Bank", kotak: "Kotak Bank", kotakbank: "Kotak Bank", yesbank: "Yes Bank", idfcfirstbank: "IDFC First Bank", indusind: "IndusInd Bank", indusindbank: "IndusInd Bank", pnb: "PNB", bankofbaroda: "Bank of Baroda", canarabank: "Canara Bank", federalbank: "Federal Bank", bandhanbank: "Bandhan Bank", aubank: "AU Bank", rblbank: "RBL Bank", mahabank: "Bank of Maharashtra", bankofmaharashtra: "Bank of Maharashtra", maharashtrabank: "Bank of Maharashtra", kotak811: "Kotak Bank", americanexpress: "Amex", aexp: "Amex", paytm: "Paytm", paytmbank: "Paytm Bank", phonepe: "PhonePe", cred: "CRED" };
export type SenderInfo = { ok: boolean; name: string; domain: string };

function domainOf(from: string): string {
  const addr = from.match(/<([^>]+)>/)?.[1] ?? from;
  return (addr.split("@")[1] ?? "").trim().toLowerCase().replace(/[>\s]+$/, "");
}

const pretty = (s: string) => (s.length <= 4 ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1));

export function senderInfo(from: string, extra: string[] = []): SenderInfo {
  const domain = domainOf(from);
  if (!domain) return { ok: false, name: "", domain };
  // Domains the owner approved in Settings (found by sender discovery), e.g. a bank this list does not know yet.
  const approved = extra.find((d) => domain === d || domain.endsWith("." + d));
  if (approved) {
    const display = from.match(/^\s*"?([^"<]+?)"?\s*<[^>]+>/)?.[1]?.trim();
    return { ok: true, name: display && !/^(no-?reply|alerts?|notifications?)$/i.test(display) ? display.slice(0, 40) : pretty(approved.split(".").slice(-3, -1)[0] ?? approved), domain };
  }
  // `.bank.in` is reserved for Indian banks, so every subdomain of it is trustworthy.
  if (domain === "bank.in" || domain.endsWith(".bank.in")) {
    const stem = domain.slice(0, -".bank.in".length).split(".").filter((l) => !["notification", "my", "mail", "email", "alerts", "delivery", "e", "em"].includes(l));
    const last = stem[stem.length - 1];
    return { ok: true, name: last ? (NAMES[last] ?? pretty(last) + " Bank") : "Bank", domain };
  }
  const hit = EXACT_DOMAINS.find((d) => domain === d || domain.endsWith("." + d));
  if (!hit) return { ok: false, name: "", domain };
  const label = hit.split(".")[0];
  return { ok: true, name: NAMES[label] ?? pretty(label), domain };
}

/** Gmail `from:` clause covering every allowed sender (used to keep the mailbox query tight). */
export const gmailFromClause = (extra: string[] = []) => "from:(" + ["bank.in", ...EXACT_DOMAINS, ...extra].join(" OR ") + ")";
