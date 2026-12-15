# How VaultMail tags your money

Every payment gets exactly one **tag** (category). Tags are decided in this order — the first rule that fires wins:

1. **Your own rule.** Re-tag a merchant once (Transactions page) and every past + future payment from that merchant follows. Stored in `category_rules`.
2. **Money-movement rules.** Credit-card bill payments → `Credit card payment` (a transfer, excluded from spend *and* income). Refunds/reversals → `Refunds`. Statements → `Statement` (dues, not spend).
3. **Keyword engine** (`src/lib/categorize.ts`) over the merchant name and UPI handle. Ordered from specific to broad.
4. **Person-to-person UPI.** A mobile-number VPA (`9876543210@ybl`) or a personal-looking payee name → `Personal transfer`.
5. **Claude smart-tag** (needs your API key; runs after every sync and from Settings). Only the still-`Uncategorized` merchants are sent, with the guide below. Answers below 0.7 confidence are ignored; confident ones become permanent rules.

## Tag taxonomy (what belongs where)
| Tag | Includes | Typical merchants / words |
|---|---|---|
| Fuel | petrol, diesel, CNG, LPG at pumps | HPCL, BPCL, IOCL / IndianOil, Shell, Nayara, Reliance BP, "petroleum", "filling station", "service station" |
| Groceries | supermarkets, quick-commerce groceries, dairy, vegetables | BigBasket, Blinkit, Zepto, Instamart, DMart, JioMart, "kirana", "supermarket" |
| Food & dining | restaurants, cafés, delivery, bakeries | Swiggy, Zomato, Starbucks, Third Wave Coffee, "cafe", "biryani", Domino's |
| Health | pharmacy, hospital, clinic, diagnostics, dental, optical, gym | Apollo, MedPlus, 1mg, PharmEasy, "pharmacy", "hospital", "diagnostic", Practo, Cult.fit |
| Transport | cabs, auto, metro, tolls, parking | Uber, Ola, Rapido, FASTag, "toll", "parking" |
| Travel | flights, trains, hotels, bookings | IRCTC, MakeMyTrip, IndiGo, Airbnb, OYO, "airlines" |
| Shopping | marketplaces, fashion, electronics, retail | Amazon, Flipkart, Myntra, Croma, "store", "mart", "traders", "enterprises" |
| Bills & utilities | electricity, water, gas, broadband, mobile, DTH | BESCOM, Tata Power, Airtel, Jio, Vi, "broadband", "recharge", BillDesk |
| Subscriptions & software | streaming, SaaS, cloud, app stores | Netflix, Spotify, Google Play, OpenAI, Anthropic, GitHub, Vercel, iCloud |
| Entertainment | movies, gaming, events | BookMyShow, PVR, INOX, Dream11 |
| Education | fees, courses | Udemy, Coursera, "school", "college", "tuition" |
| Rent & housing | rent, maintenance, society | NoBroker, "rent", "maintenance" |
| Insurance | premiums | LIC, Acko, PolicyBazaar, Star Health |
| Investments | SIPs, brokers, NPS | Zerodha, Groww, Kuvera, "mutual fund", "SIP" |
| Taxes & government | income tax, GST, challans, fines, RTO, courts, jail/police payments | "challan", "TDS", "GST", "RTO", "superintendent" |
| Fees & charges | bank/card fees, interest, EMI | "annual fee", "late fee", "processing fee", "GST on", "EMI" |
| Cash withdrawal | ATM | "ATM", "cash withdrawal" |
| Personal transfer | UPI to individuals | mobile-number VPAs, person names |
| Credit card payment | paying your card bill | "payment received towards your credit card" |
| Income | salary, interest, dividends | "salary", "NEFT CR", "interest credited" |
| Refunds | refunds and reversals | "refund", "reversal" |

## What the standards say (researched)
Card networks and NPCI classify merchants by **MCC (Merchant Category Code, ISO 18245)**. Confirmed in NPCI/bank published material:
`5541`/`5542` fuel stations (and `5983` fuel dealers) · `5411` grocery stores & supermarkets · `5812` restaurants · `5814` fast food ·
`5912` drug stores & pharmacies. Hospitals are normally in the `80xx` family (e.g. `8062`, `8011` doctors, `8021` dentists) — **not confirmed in the sources I could reach**, so the
engine does not depend on MCCs: Indian bank alerts almost never print an MCC, only the merchant name, so tagging is name-based. MCCs are the reference for the taxonomy above, and a merchant-level code can differ
from intuition (e.g. one pharmacy chain is coded `8099`). When a future bank alert includes an MCC, `src/lib/categorize.ts` is the place to map it.
Sources: NPCI UPI statistics & bank MDR sheets (Canara Bank), Open Money MCC guide, cardexpress.in MCC lookup.

## Bank-specific notes
- **RBL**: `*.rbl.bank.in` sender; card alerts are `INR… spent at <MERCHANT> on RBL Bank credit card (<last4>)`; ignore "AVL limit". Card repayments are transfers.
- **Kotak**: domain moved to `kotak.bank.in` (31 Oct 2025); email alerts are free (SMS now charges). Amounts in statements are tagged `(Dr)`/`(Cr)`.
- **HDFC**: UPI alerts carry a 12-digit RRN used to dedupe against the statement.
- **Bank of Maharashtra**: statements (net-banking PDF/Excel) have a leading serial number column; import via **Reports → Import** (CSV/PDF).
- Unknown bank? **Settings → Bank senders → Find banks I'm missing** scans your inboxes and lets you allow the real sender.

## Extending
Add a keyword to the matching line in `KEYWORDS` (`src/lib/categorize.ts`) and a test in `tests/parser.test.ts`. For one-off exceptions just re-tag in the UI (that creates a rule).
