# VaultMail: self-hosting guide

Run everything on your Mac: database, login, app and the 10-minute sync. **No Vercel, no Supabase cloud.**
Your data stays in a Postgres volume on that machine. GitHub pushes deploy automatically. Cloudflare Tunnel publishes it at
`https://finance.example.com`.

```
 you ──https──▶ Cloudflare ──tunnel──▶ cloudflared (always-on Mac)
                                         │
                              Caddy gateway :8080  (Docker)
                      ┌───────────────────┴─────────────────────┐
         /auth/v1/{token,user,logout,…}                everything else
                      │                                          │
              GoTrue (login, Docker)                 Next.js app :3100 (launchd)
                      │                                          │ server-side only
                      └──────────── Postgres (Docker volume) ◀───┘  via 127.0.0.1:54321
 launchd: app (always on) · sync every 10 min · backup 02:30 daily        GitHub push ─▶ self-hosted runner ─▶ scripts/deploy.sh
```
The database REST API and every `/admin` endpoint are **not** reachable from the internet; only the login endpoints are.
(The login/DB pieces are Supabase's open-source GoTrue + PostgREST running locally — no Supabase account involved.)

## 0. Do this by pasting into Claude Code on your Mac
> Open this repo and follow `docs/SELF_HOSTING.md` end to end on this Mac: run the setup, wire the Cloudflare tunnel hostname, register the GitHub
> runner, verify every item in the checklist, and tell me what you could not do yourself. Never print secrets. Ask me before deleting anything.

## 1. Prerequisites (always-on Mac)
- macOS with **Docker Desktop** or **OrbStack** running (enable *start at login*), **Node 22+**, **git**, **cloudflared** (`brew install cloudflared`).
- Keep the Mac awake: *System Settings → Energy → Prevent automatic sleeping when the display is off*, and *Start up automatically after a power failure*.

## 2. Install (one command)
```bash
git clone https://github.com/Adnanali5454/Financialtracker.git ~/vaultmail && cd ~/vaultmail
./scripts/setup-mac.sh --email you@example.com --url https://finance.example.com
```
It generates all secrets (`.env.local`, `deploy/.env`), starts Postgres + login + API + gateway in Docker, applies the schema, creates your
owner login (**the password is printed once — save it in your password manager**), builds the app and installs three launchd services.
**Back up `.env.local` and `deploy/.env`** (e.g. to your password manager). `TOKEN_ENCRYPTION_KEY` inside decrypts your stored Gmail tokens, Claude key and statement passwords.

## 3. Cloudflare Tunnel → `finance.example.com`
Your tunnel already serves `example.com`; add one hostname that points at the gateway on port **8080** (not 3100).
- **Dashboard:** Zero Trust → Networks → Tunnels → *your tunnel* → Public hostname → Add: subdomain `finance`, domain `example.com`, service **HTTP** `localhost:8080`.
- **or config file:** add above the catch-all rule
  ```yaml
  ingress:
    - hostname: finance.example.com
      service: http://localhost:8080
    # …existing rules…
    - service: http_status:404
  ```
  then `cloudflared tunnel route dns <TUNNEL-NAME> finance.example.com` and restart cloudflared.
- **Recommended second lock:** Zero Trust → Access → Applications → Self-hosted → `finance.example.com` → policy *Allow* only your email (one-time PIN). Anyone must pass Cloudflare **and** your VaultMail login.
- In Cloudflare, make sure **WebSockets** are on (default) and caching is *bypassed* for this hostname.

## 4. Google (Gmail access)
Google Cloud Console → your OAuth client → **Authorized redirect URIs** → add `https://finance.example.com/api/oauth/google/callback`.
Put the client id/secret in `.env.local` (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), then `launchctl kickstart -k gui/$(id -u)/com.vaultmail.app`.
Set the consent screen to **In production** (or keep adding every inbox as a Test user; Testing mode expires refresh tokens after 7 days).

## 5. GitHub push → automatic deploy on your Mac
A self-hosted GitHub Actions runner on your Mac runs `scripts/deploy.sh` whenever `main` changes. GitHub never needs to reach your Mac.
1. GitHub → repo **Settings → Actions → Runners → New self-hosted runner → macOS / ARM64**; follow the shown download + `./config.sh` commands, and when asked for labels enter **`selfhosted`**.
2. Install it as a service: `./svc.sh install && ./svc.sh start` (inside the runner folder).
3. Make `node` and `docker` visible to it: add a line to the runner folder's `.env` file: `PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin` (and your nvm node path if you use nvm). Restart the service.
4. If the repo isn't at `~/vaultmail`, add repo variable `APP_DIR` (Settings → Variables).
5. Turn it on: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name `SELF_HOSTED_DEPLOY`, value `true`.
6. Test: push any commit (or *Actions → Deploy to self-hosted runner → Run workflow*). `deploy.sh` pulls, type-checks, runs tests, **builds aside**, applies DB migrations, swaps, restarts, health-checks and **rolls back automatically** if unhealthy.
Security note: self-hosted runners should only run for a **private** repo you control, so work from a private copy of this repository. The deploy workflow skips itself in a public one. Never make your copy public while the runner is installed.

## 6. Bring your existing data over (optional, one time)
1. Copy the **old** `TOKEN_ENCRYPTION_KEY` from Vercel (Project → Settings → Environment Variables) into `.env.local` **before** importing, so stored Gmail tokens/keys stay decryptable. (Otherwise just reconnect Gmail and re-enter keys.)
2. From Supabase (cloud) → Project Settings → API: copy the project URL and the **service_role** key.
3. ```bash
   CLOUD_URL=https://xxxx.supabase.co CLOUD_SERVICE_KEY=… node scripts/migrate-cloud-to-local.mjs --email you@example.com
   ```
   Re-runnable. It copies workspaces, inboxes, messages, transactions, tags/rules and settings into the local DB.

## 7. Verification checklist (do all before decommissioning)
- [ ] `https://finance.example.com/login` loads; wrong password is rejected; your login works.
- [ ] `curl https://finance.example.com/rest/v1/` and `/auth/v1/admin/users` return **404** (not exposed).
- [ ] `docker compose -f deploy/docker-compose.yml ps` shows db/auth/rest/gateway **healthy**.
- [ ] `launchctl list | grep vaultmail` shows `app`, `sync`, `backup`.
- [ ] Connect Gmail (both inboxes) → Settings shows *connected*; **Sync now** reads bank mail.
- [ ] `tail ~/Library/Logs/vaultmail-sync.log` gets a new line every 10 minutes.
- [ ] Push a trivial commit → the runner deploys it (Actions tab green) and the site stays up.
- [ ] `./scripts/backup.sh` creates a file in `~/VaultMailBackups`.
- [ ] Reboot your Mac → everything comes back by itself.

## 8. Decommission the old stack (only after §7 passes)
1. **Vercel:** project *financial* → Settings → Delete project; also GitHub → Settings → Integrations → Vercel → remove the repo, so pushes stop deploying there.
2. **Supabase cloud:** keep read-only for a week as a safety net, then Project Settings → General → Delete project.
3. Remove old Vercel/Supabase secrets from anywhere else you stored them. Rotate nothing else: the new install has its own fresh secrets.

## 9. Day-2 operations
| Task | Command |
|---|---|
| App logs | `tail -f ~/Library/Logs/vaultmail-app.log` |
| Sync log | `tail -f ~/Library/Logs/vaultmail-sync.log` |
| Restart app | `launchctl kickstart -k gui/$(id -u)/com.vaultmail.app` |
| Manual deploy | `cd ~/vaultmail && ./scripts/deploy.sh` (`FORCE=1` to redeploy same commit) |
| Backend status | `cd ~/vaultmail/deploy && docker compose ps` |
| Backup now | `./scripts/backup.sh` (nightly 02:30, keeps 30 days) |
| Restore | `cd deploy && docker compose exec -T db pg_restore -U postgres -d postgres --clean --if-exists < ~/VaultMailBackups/FILE.dump` |
| Change/reset owner password | `node scripts/create-owner.mjs --email you@example.com --password 'new-long-password'` |
| Extra Basic-auth gate | set `GATE_USER` / `GATE_PASS` in `.env.local`, restart the app |

## 10. Security model
- Login: a single owner account; public sign-up is disabled and not even routed. Sessions are HttpOnly cookies.
- Public surface: only the app and the login endpoints. Postgres is bound to `127.0.0.1` only; the DB API and admin API are unreachable from outside.
- Secrets live only in `.env.local` / `deploy/.env` (mode 600, git-ignored). Stored tokens, API keys and statement passwords are AES-256-GCM encrypted in the DB.
- Bank mail is read **read-only**, only from bank/UPI senders. Nothing in this system can move money.
- Add Cloudflare Access (§3) so strangers never reach the login page at all.

## 11. Troubleshooting
- **Auth container restarting** → `cd deploy && docker compose exec -T db psql -U postgres < db/auth-owner.sql && docker compose restart auth` (setup does this for you).
- **Port 3100 busy** → change `-p` in `scripts/run-app.sh` and the `host.docker.internal:3100` line in `deploy/Caddyfile`, then `docker compose restart gateway`.
- **Cloudflare 502** → the app is down: `launchctl kickstart -k gui/$(id -u)/com.vaultmail.app`; check the app log.
- **Login loops** → `APP_URL` / `NEXT_PUBLIC_SUPABASE_URL` in `.env.local` must be exactly the public `https://…` origin; rebuild after changing them (`./scripts/deploy.sh` with `FORCE=1`).
- **Docker not up after reboot** → enable *Start Docker Desktop when you sign in*; containers use `restart: unless-stopped`.

## 12. Notes for an always-on Mac
- A GitHub Actions runner service can't read the macOS keychain, so fetch `origin` over SSH with a **read-only deploy key** and keep pushes on HTTPS.
- `com.vaultmail.watchdog` (launchd, every 60 s) restarts Docker, the backend containers, the app and the Cloudflare tunnel if any of them is down; log: `~/Library/Logs/vaultmail-watchdog.log`.
- Point your Cloudflare tunnel hostname (for example `finance.example.com`) at `localhost:8080`.
