export const CATEGORIES = [
  "Food & dining", "Groceries", "Fuel", "Transport", "Travel", "Shopping", "Bills & utilities", "Subscriptions & software",
  "Entertainment", "Health", "Education", "Rent & housing", "Insurance", "Investments", "Taxes & government",
  "Fees & charges", "Cash withdrawal", "Personal transfer", "Credit card payment", "Income", "Refunds", "Statement", "Uncategorized",
] as const;
export type Category = (typeof CATEGORIES)[number];

// Order matters: specific merchants/types first, broad words last. Matched against merchant + UPI handle only.
const KEYWORDS: Array<[Category, RegExp]> = [
  ["Cash withdrawal", /\batm\b|cash (?:withdrawal|wdl)|\bnfs\b/i],
  ["Fuel", /petrol|petroleum|service station|petro ?pump|fuel station|bunk\b|reliance petro|jio-?bp|essar|\bfuel\b|\bcng\b|\blpg\b|hpcl|bpcl|\biocl\b|indian ?oil|bharat petro|reliance bp|nayara|shell\b|filling station|gas station|\bhp pay/i],
  ["Groceries", /bigbasket|swiggy ?instamart|licious|freshtohome|country ?delight|big ?bazaar|star ?bazaar|blinkit|zepto|instamart|dmart|avenue supermarts|grocer|supermarket|super ?market|kirana|reliance (?:fresh|smart)|nature'?s basket|more retail|vegetable|fruit|dairy|\bmilk|provision|jiomart|spencer/i],
  ["Food & dining", /swiggy|zomato|restaurant|resto\b|cafe|caf[eé]\b|coffee|third wave|starbucks|chaayos|dominos?|pizza|burger|kfc|mcdonald|subway|bakery|biryani|dhaba|eatery|\bfood|kitchen|\bchai\b|barbeque|sweets|ice ?cream|juice|bar & grill|\bpub\b|brewery|faasos|box8|eatsure|haldiram/i],
  ["Health", /pharmac|pharma\b|nursing home|path ?lab|thyrocare|lal ?path|metropolis|dr\.? |physio|ayurved|homeo|medicine|medical|medicos|chemist|apollo|medplus|1mg|netmeds|pharmeasy|hospital|clinic|diagnostic|\blab\b|labs\b|dental|practo|doctor|healthcare|wellness|optical|lenskart|cult\.?fit|gym\b/i],
  ["Travel", /irctc|makemytrip|goibibo|indigo|air ?india|vistara|akasa|spicejet|airlines?|airport|cleartrip|ixigo|\boyo\b|airbnb|booking\.com|agoda|redbus|abhibus|hotels?\b|resort|\bstays?\b|yatra|railway|\bnh ?ai\b/i],
  ["Transport", /\buber\b|\bola\b|olacabs|rapido|\bmetro\b|fastag|parking|\btoll\b|bmtc|\bbest\b bus|namma|blusmart|\bcab\b|taxi|auto ?rickshaw|zoomcar/i],
  ["Subscriptions & software", /netflix|spotify|hotstar|disney|prime video|youtube|apple\b|itunes|google (?:play|one|workspace|cloud)|microsoft|adobe|openai|chatgpt|anthropic|claude|github|notion|canva|linkedin|zoom\b|slack|icloud|vercel|supabase|digitalocean|aws\b|amazon web|jiocinema|sonyliv|zee5|audible|dropbox/i],
  ["Entertainment", /bookmyshow|\bpvr\b|\binox\b|cinema|movie|gaming|steam\b|dream11|\bmpl\b|playstation|xbox|amusement|wonderla|imagica/i],
  ["Bills & utilities", /electric|bescom|msedcl|tneb|tata power|adani electricity|water (?:board|works|supply)|gas (?:agency|bill)|mahanagar|indane|bharat ?gas|airtel|\bjio\b|vodafone|\bvi\b|bsnl|act fibernet|broadband|recharge|\bdth\b|tata ?(?:play|sky)|postpaid|billdesk|bill ?pay|municipal|\bmseb\b|piped gas/i],
  ["Education", /school|college|university|tuition|udemy|coursera|byju|unacademy|upgrad|academy|institute|exam fee|\bcbse\b|vidyalaya/i],
  ["Rent & housing", /\brent\b|landlord|nobroker|housing\b|society|maintenance|apartment|\bpg\b|hostel/i],
  ["Insurance", /insurance|\blic\b|premium|acko|policybazaar|digit\b|star health|\bhdfc life|max life|icici pru|bajaj allianz/i],
  ["Investments", /zerodha|groww|upstox|mutual fund|\bsip\b|\bnps\b|kuvera|indmoney|smallcase|angel (?:one|broking)|\bcoin\b|5paisa|paytm money|\bbse\b|\bnse\b/i],
  ["Taxes & government", /income ?tax|\bgst\b|\btds\b|challan|\bjail\b|police|court|\brto\b|passport|government|govt|traffic|stamp duty|registrar|treasury|superintend|\bnagar ?palika|e-?challan|\bmca\b|epfo|\bdigilocker/i],
  ["Fees & charges", /annual fee|joining fee|late (?:payment )?fee|processing fee|convenience fee|\bgst on\b|finance charge|\binterest\b|\bemi\b|surcharge|renewal fee/i],
  ["Shopping", /amazon|flipkart|myntra|ajio|meesho|nykaa|croma|reliance digital|decathlon|ikea|tata ?cliq|shoppers stop|lifestyle|westside|pantaloons|max fashion|retail|\bstore\b|\bmart\b|\bmall\b|enterprises|traders|textile|garments|fashion|jewel|electronics|mobile|furniture|bazaar|bazar|emporium|footwear|stationery|boutique|\bshop\b/i],
];

export type Rule = { match_text: string; category: string };
const MOBILE_VPA = /^\d{10}$/;
const PERSON = /^[a-z]+(?: [a-z]+){1,3}$/i;
const BUSINESS_HINT = /\b(pvt|ltd|llp|store|stores|mart|traders|enterprises|services|solutions|foods|restaurant|cafe|pharmacy|medical|petroleum|hotel|bank|payments|technologies|retail|supermarket|kitchen|bakery|sweets|salon|clinic)\b/i;

export function normaliseMerchant(raw: string): string {
  const s = raw.replace(/[*#]+/g, " ").replace(/\s{2,}/g, " ").replace(/[\s.\-,:;]+$/g, "").trim();
  if (!s) return "";
  const letters = s.replace(/[^A-Za-z]/g, "");
  // Banks shout merchants in capitals; title-case them for readability.
  if (letters && letters === letters.toUpperCase()) {
    return s.toLowerCase().replace(/(^|[\s&(/-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase()).replace(/(?<=\S )(Of|And|The|In|At|For)\b/g, (w) => w.toLowerCase());
  }
  return s;
}

export function categorise(input: { merchant: string; vpa?: string; kind: string; rules?: Rule[]; cardPayment?: boolean }): { category: Category | string; source: "rule" | "keyword" | "default" } {
  const m = input.merchant.toLowerCase();
  for (const r of input.rules ?? []) if (r.match_text && m.includes(r.match_text.toLowerCase())) return { category: r.category, source: "rule" };
  if (input.cardPayment) return { category: "Credit card payment", source: "keyword" };
  if (input.kind === "refund") return { category: "Refunds", source: "keyword" };
  const hay = `${input.merchant} ${input.vpa ?? ""}`;
  for (const [cat, re] of KEYWORDS) if (re.test(hay)) return { category: cat, source: "keyword" };
  const local = (input.vpa ?? "").split("@")[0];
  if (MOBILE_VPA.test(local)) return { category: "Personal transfer", source: "keyword" };
  if (input.vpa && PERSON.test(input.merchant) && !BUSINESS_HINT.test(input.merchant)) return { category: "Personal transfer", source: "keyword" };
  if (input.kind === "credit") return { category: /salary|payroll/i.test(hay) ? "Income" : "Income", source: "default" };
  return { category: "Uncategorized", source: "default" };
}

/** Guidance handed to Claude when it tags merchants the keyword engine could not place (kept in sync with docs/TAGS.md). */
export const TAG_GUIDE = `Indian context. Fuel = petrol/diesel/CNG pumps (HPCL, BPCL, IOCL/IndianOil, Shell, Nayara, any "petroleum"/"service station"). Health = pharmacies (Apollo, MedPlus, 1mg), hospitals, clinics, diagnostics/path labs, dental, optical, gyms. Groceries = supermarkets, kirana, dairy, quick-commerce groceries (BigBasket, Blinkit, Zepto, DMart). Food & dining = restaurants, cafes, bakeries, delivery apps. Taxes & government = challans, fines, RTO, courts, police/jail, GST/TDS. Bills & utilities = electricity, water, gas, broadband, mobile recharge, DTH. A payee that is just a person's name paid by UPI is Personal transfer. Merchant names from banks are often truncated or in capitals ("CITY PETROLEUM CNG" is Fuel).`;
