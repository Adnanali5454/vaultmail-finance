<p align="center">
  <img src="docs/assets/banner.svg" alt="VaultMail Finance" width="100%" />
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0ea5e9.svg"></a>
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-000000?logo=next.js">
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Auth%20%2B%20Postgres%20%2B%20RLS-3ECF8E?logo=supabase&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="Self-hosted" src="https://img.shields.io/badge/deploy-self--hosted-8b5cf6">
  <img alt="Tests" src="https://img.shields.io/badge/tests-38%20passing-22c55e">
</p>

<h3 align="center">Your inbox already knows where your money went. VaultMail reads it so you don't have to.</h3>

<p align="center">
  A private, single-user finance dashboard that connects to your mailbox <b>read-only</b>, extracts bank alerts,
  card transactions, UPI payments, receipts and statements into a clean ledger, and gives you a dashboard,
  smart tagging, Telegram alerts and an AI analyst on top. It runs entirely on hardware you own.
</p>

---


## See it in action

<p align="center">
  <img src="docs/assets/hero.png" alt="VaultMail hero" width="100%">
</p>

### Demo video

<p align="center">
  <a href="docs/assets/demo.mp4"><img src="docs/assets/demo.gif" alt="VaultMail demo: the overview, smart insights, banks, transactions, tags and reports" width="88%"></a>
  <br><sub>Screen recording (24 s). Click for the full-quality MP4. Signs in and walks through the overview, smart insights, banks, transactions, tags and reports.</sub>
</p>

### Animated walkthrough

<p align="center">
  <a href="docs/assets/walkthrough.mp4"><img src="docs/assets/walkthrough.gif" alt="VaultMail animated walkthrough" width="88%"></a>
  <br><sub>Feature walkthrough. Click for the MP4.</sub>
</p>

### Screenshots

<table>
<tr><td width="50%"><a href="docs/assets/01-overview.png"><img src="docs/assets/01-overview.png" alt="Overview"></a><br><b>Overview</b><br><sub>Money in, money out and where it went, straight from bank alert emails.</sub></td><td width="50%"><a href="docs/assets/02-smart.png"><img src="docs/assets/02-smart.png" alt="Smart insights"></a><br><b>Smart insights</b><br><sub>Forecasts, budgets and things worth a second look.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/03-banks.png"><img src="docs/assets/03-banks.png" alt="Banks"></a><br><b>Banks</b><br><sub>Which banks and UPI apps you use most, and what you spend on each.</sub></td><td width="50%"><a href="docs/assets/04-transactions.png"><img src="docs/assets/04-transactions.png" alt="Transactions"></a><br><b>Transactions</b><br><sub>Review and confirm; tag a merchant once and it is remembered.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/05-tags.png"><img src="docs/assets/05-tags.png" alt="Tags"></a><br><b>Tags</b><br><sub>How much goes to food, transport and everything else.</sub></td><td width="50%"><a href="docs/assets/06-reports.png"><img src="docs/assets/06-reports.png" alt="Reports and import"></a><br><b>Reports and import</b><br><sub>Export CSV or import a bank statement.</sub></td></tr>
<tr><td width="50%"><a href="docs/assets/07-settings.png"><img src="docs/assets/07-settings.png" alt="Settings"></a><br><b>Settings</b><br><sub>Read-only inboxes, bank senders, statement passwords and Telegram alerts.</sub></td><td></td></tr>
</table>

### How it works

VaultMail reads only bank and card alert emails from an allow-list of senders, parses each into a transaction, de-duplicates it, learns your tags, and then shows budgets, insights and alerts. Nothing is ever paid or moved.

```mermaid
flowchart LR
  A[Mailbox<br/>read-only OAuth] -->|allowlisted senders only| B[Sync every 10 min]
  B --> C{Alert or statement?}
  C -->|alert| D[Parse transaction]
  C -->|PDF| E[Unlock + parse statement]
  D --> F[De-duplicate]
  E --> F
  F --> G[(Postgres via PostgREST<br/>pending_review)]
  G --> H[Auto-tag from learned rules]
  H --> I[Overview, budgets, Ask AI]
  G --> J[Telegram alerts]
```

<sub>All media above was captured from a local run against seeded dummy data (fake names, `example.com` addresses). No mailbox is connected: the 425 transactions, budgets and recurring items were inserted as invented data (fictional merchants, one demo inbox shown as connected), so syncing and Ask AI were not exercised. The local Supabase-style stack ran in its own isolated Docker project.</sub>

## Table of contents

- [See it in action](#see-it-in-action)
- [Why VaultMail](#why-vaultmail)
- [Features](#features)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Quick start (local)](#quick-start-local)
- [Configuration](#configuration)
- [Self-hosting in production](#self-hosting-in-production)
- [Security model](#security-model)
- [Accuracy model](#accuracy-model)
- [Project layout](#project-layout)
- [API surface](#api-surface)
- [Testing](#testing)
- [Known limits](#known-limits)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credit](#license-and-credit)

---

## Why VaultMail

Every bank, card issuer and payment app already emails you a receipt for every transaction. Personal finance apps ask you to
hand over your bank credentials or pay for an aggregator. VaultMail takes the opposite route:

| | Typical finance app | VaultMail |
|---|---|---|
| Data source | Bank credentials or a paid aggregator | The alerts already in your inbox |
| Access level | Often read **and** write to accounts | Mailbox **read-only** scope, no payments, ever |
| Where data lives | Vendor cloud | Your own Postgres, on your own machine |
| Cost | Subscription | Free, MIT licensed |
| Lock-in | Proprietary export | CSV export, plain SQL schema |

## Features

**Ingestion**
- Gmail (OAuth, read-only scope) with multiple inboxes per user; Microsoft provider scaffolded.
- Strict sender allowlist (`src/lib/senders.ts`) so only banks, card issuers and payment apps are ever fetched.
- Event-pattern parser for debit, credit, card spend, UPI, refunds and card bill payments. Marketing, OTP, KYC and declined mails are ignored.
- Locked PDF statements: store each bank's PDF password (AES-256-GCM encrypted), and the sync unlocks, parses and reconciles statements automatically.
- CSV and PDF statement import for historical data, with de-duplication against email alerts by 12-digit reference and amount/date matching.
- Foreign-currency amounts converted at the transaction-date rate (frankfurter.app, with open.er-api.com as fallback).

**Review and organisation**
- Every extracted transaction lands as `pending_review`; nothing is trusted until you confirm it.
- Tag a merchant once and a learned rule (`category_rules`) re-tags every past and future payment.
- Credit-card bill payments are classified as transfers, never double-counted as spend.
- Statements record total due, minimum due and due date without counting as spend.

**Insight**
- Overview dashboard, per-bank spend, bank x tag heat table, drill-downs (Recharts).
- Budgets, smart alerts for unusual spend, and a reconcile view that matches statements against alerts.
- **Ask AI**: bring your own Claude API key. Answers are computed by a deterministic query tool over your ledger, so the model explains numbers rather than inventing them.
- CSV exports for every view.

**Notifications and automation**
- Telegram bot: instant transaction alerts plus a daily summary.
- Scheduled sync every 10 to 15 minutes (cron route protected by a bearer secret), plus sync on dashboard open.
- Command palette (cmdk) for fast navigation.

## How it works

```mermaid
flowchart LR
  A[Mailbox<br/>read-only OAuth] -->|allowlisted senders only| B[Sync engine<br/>src/lib/gmail.ts]
  B --> C{Message type}
  C -->|alert| D[Transaction parser]
  C -->|statement PDF| E[PDF unlock + statement parser]
  C -->|other| X[Ignored]
  D --> F[De-duplicate<br/>ref / amount / date]
  E --> F
  F --> G[(Postgres<br/>transactions: pending_review)]
  G --> H[Auto-tag<br/>learned rules]
  H --> I[Dashboard / Budgets / Ask AI]
  G --> J[Telegram alerts]
```

## Architecture

```mermaid
flowchart TB
  subgraph Host["Your always-on machine"]
    direction TB
    subgraph Docker["docker compose (deploy/)"]
      PG[(Postgres)]
      GT[GoTrue<br/>auth]
      PR[PostgREST]
      CD[Caddy<br/>reverse proxy]
    end
    APP[Next.js app<br/>service on :3100]
    SYNC[Sync timer<br/>every 10 min]
  end
  U[Browser] -->|HTTPS via tunnel| CD
  CD --> APP
  CD --> GT
  CD --> PR
  APP --> PR --> PG
  GT --> PG
  SYNC -->|Bearer CRON_SECRET| APP
  GH[GitHub push] -->|self-hosted runner| DEP[scripts/deploy.sh<br/>test, build, migrate, swap, health-check, rollback]
  DEP --> APP
```

- **Frontend and API:** Next.js 15 App Router, React 19, server components for data-heavy pages.
- **Auth and data:** the Supabase open-source stack (GoTrue + PostgREST + Postgres) with Row Level Security on every user table.
- **Deploys:** zero-downtime build-aside deploys with automatic rollback when the health check fails.
- **No vendor cloud required.** The same code also runs against hosted Supabase and Vercel if you prefer.

## Quick start (local)

New to this? Follow the [step-by-step guide](docs/STEP_BY_STEP.md). It starts from an empty computer.

**Prerequisites:** Node.js 22+, Docker, a Google Cloud OAuth client (Web application) with the Gmail API enabled.

```bash
git clone https://github.com/Adnanali5454/vaultmail-finance.git
cd vaultmail-finance
npm install

# 1. Generate secrets and an .env.local
node scripts/gen-env.mjs --url http://localhost:3000   # writes .env.local + deploy/.env with fresh secrets

# 2. Start the database, auth and REST layer
docker compose -f deploy/docker-compose.yml up -d
bash scripts/apply-schema.sh         # supabase/schema.sql + migrations

# 3. Create the owner account and run the app
node scripts/create-owner.mjs --email you@example.com   # prints the password once
npm run dev                          # http://localhost:3000
```

Then sign in, open **Settings → Inboxes**, connect Gmail, and press **Sync**. While your Google OAuth app is in *Testing* mode,
add each inbox as a test user in Google Cloud Console first.

## Configuration

Copy `.env.example` to `.env.local` and fill in:

| Variable | Required | Secret | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | no | URL of your Supabase/PostgREST gateway |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | no | Public anon key (RLS enforces access) |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **yes** | Server-only key used by the scheduled sync. Never expose as `NEXT_PUBLIC_` |
| `APP_URL` | yes | no | Canonical public URL, no trailing slash (OAuth redirects) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | yes | **yes** | Google OAuth Web client |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` / `MICROSOFT_TENANT_ID` | no | **yes** | Optional Microsoft OAuth |
| `TOKEN_ENCRYPTION_KEY` | yes | **yes** | Base64 32-byte key: `openssl rand -base64 32` |
| `CRON_SECRET` | yes | **yes** | Bearer secret for `/api/cron/sync`: `openssl rand -hex 32` |

Optional, per-user, set in the UI (stored encrypted): Claude API key for Ask AI, Telegram bot token and chat, statement PDF passwords.

## Self-hosting in production

The full runbook, covering Docker services, the background app and sync services, the reverse proxy, tunnel, backups, the
watchdog, and push-to-deploy with a self-hosted GitHub Actions runner, lives in
**[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)**.

In short:

1. `scripts/setup-mac.sh` installs the Docker stack and dependencies (the scripts target macOS with launchd; on Linux, use systemd units with the same commands).
2. `scripts/install-launchd.sh` registers the app, the sync tick, the nightly backup and the watchdog as background services.
3. In a **private** copy of this repository, register a self-hosted GitHub Actions runner with the label `selfhosted` and set the Actions variable `SELF_HOSTED_DEPLOY` to `true`; every push to `main` runs `scripts/deploy.sh`.
4. `scripts/backup.sh` takes compressed nightly database dumps (30-day retention). Store them on an encrypted disk and test a restore before you rely on it.

## Security model

VaultMail handles the most sensitive data you have, so the defaults are strict:

- **Read-only by design.** The mailbox scope is read-only. There is no payment, transfer or write-to-bank code path anywhere in the project.
- **Encryption at rest for credentials.** OAuth refresh tokens, the Claude key, the Telegram token and PDF passwords are encrypted with AES-256-GCM (`src/lib/crypto.ts`) before storage.
- **Row Level Security.** User-facing queries go through the anon key with RLS; the service-role key is used only by the cron worker, server-side.
- **Signed OAuth state** (`src/lib/oauth-state.ts`) to prevent CSRF on the connect flow.
- **Email is untrusted input.** Parsers are conservative and never execute or render remote content. Transactions stay `pending_review` until you confirm them.
- **Secrets never committed.** `.env*` is git-ignored; generate fresh secrets with `scripts/gen-env.mjs`.
- Google may require sensitive/restricted-scope verification before you add users beyond your own test account.

Found a vulnerability? Please follow [SECURITY.md](SECURITY.md) and report it privately.

## Accuracy model

VaultMail is a **tracker, not a bank of record**. Reconcile against your statements.

- Only allowlisted senders are fetched (`src/lib/senders.ts`, plus extra senders you add in Settings).
- Alerts are parsed by event patterns (`src/lib/transaction-parser.ts`), and unknown shapes are skipped rather than guessed.
- Statement PDFs are parsed balance-aware where the format allows, with Claude as an optional fallback, then reconciled against email alerts.
- De-duplication (`src/lib/dedupe.ts`) matches on payment reference first, then amount, date and direction.
- The parser ships with Indian bank and UPI formats out of the box. Adding a new bank is a matter of adding its sender and a pattern plus a test; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Project layout

```
src/
  app/
    (app)/            overview, banks, transactions, tags, smart, reconcile, ask, reports, settings
    api/              accounts, ai, ask, auth, budgets, cron, export, health, import,
                      oauth, senders, settings, sync, transactions
    _components/      client components (charts, tables, command palette)
  lib/
    gmail.ts          listing, fetching and sync engine (manual sync + cron)
    transaction-parser.ts   strict bank / card / UPI event parser (unit tested)
    pdf-statement.ts, smartstatement.ts   locked PDF statements
    dedupe.ts         cross-source de-duplication
    categorize.ts     tagging and learned rules
    analytics.ts      pure dashboard aggregations
    notify.ts         Telegram alerts and daily summary
    crypto.ts         AES-256-GCM helpers
    fx.ts             currency conversion
    query-tool.ts     deterministic query tool behind Ask AI
    providers/        google.ts, microsoft.ts
supabase/             schema.sql + incremental migrations
deploy/               docker-compose (Postgres, GoTrue, PostgREST, Caddy), Caddyfile, service definitions
scripts/              setup, deploy, backup, watchdog, sync tick, env generator
tests/                node:test suites: parser, statement, smart, data
docs/                 SELF_HOSTING.md, TAGS.md
```

## API surface

All routes live under `src/app/api/` and require a signed-in session unless noted.

| Route | Purpose |
|---|---|
| `GET /api/health` | Liveness check used by the deploy script (public) |
| `POST /api/sync/initial` | Sync the signed-in user's inboxes (`mode: "new" \| "rescan"`) |
| `GET/POST /api/cron/sync` | Scheduled sync for all users (Bearer `CRON_SECRET`) |
| `/api/oauth/*` | Connect and callback for mailbox providers |
| `/api/accounts`, `/api/senders`, `/api/settings` | Inboxes, allowlist additions, user settings |
| `/api/transactions` | List, confirm, re-tag, ignore |
| `/api/budgets` | Budgets and alerts |
| `/api/import` | CSV and PDF statement import |
| `/api/export` | CSV export |
| `/api/ask`, `/api/ai` | Ask AI over your own ledger |

## Testing

```bash
npm run typecheck   # strict TypeScript
npm test            # 38 node:test cases: parser, statements, smart rules, data helpers
npm run build       # production build
```

Every fixture in `tests/` is synthetic. Never commit real statements, alerts or account numbers.

## Known limits

Being upfront saves you time:

- **A tracker, not a bank of record.** Reconcile against your statements. Unknown alert shapes are skipped rather than guessed, and transactions stay pending review until you confirm them.
- **Gmail only for now.** Microsoft 365 / Outlook and IMAP sync are on the roadmap.
- **Built around Indian bank and UPI formats.** Other countries and banks need a new parser pattern and a test (see CONTRIBUTING).
- **Google verification.** Google may require sensitive-scope verification before you add users beyond your own test account.
- **Read-only on purpose.** There is no code path that moves money.

Found a gap? [Open an issue](https://github.com/Adnanali5454/vaultmail-finance/issues).

## Roadmap

- [ ] Microsoft 365 / Outlook sync (provider scaffold exists)
- [ ] IMAP provider for any mailbox
- [ ] Pluggable parser packs per country and bank
- [ ] Recurring payment and subscription detection
- [ ] Mobile-friendly PWA install
- [ ] Encrypted off-site backup targets

## Contributing

Pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md). Parser contributions must include a synthetic test
fixture; never paste a real email.

## License and credit

Released under the [MIT License](LICENSE).

**Copyright © 2026 Syed Ali Adnan.** You are free to use, modify and distribute this project, including commercially. The MIT
License requires that the copyright notice and license text stay with every copy or substantial portion. If you build on
VaultMail, please credit **Syed Ali Adnan** with a link to [github.com/Adnanali5454](https://github.com/Adnanali5454) in your README or about page.
