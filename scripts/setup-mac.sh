#!/usr/bin/env bash
# One-shot installer for your Mac. Run from the repo root:
#   ./scripts/setup-mac.sh --email you@example.com [--url https://finance.example.com]
# Safe to re-run: it never overwrites existing secrets. Everything stays on this machine.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
URL="https://finance.example.com"; EMAIL=""
while [ $# -gt 0 ]; do case "$1" in --url) URL="$2"; shift 2;; --email) EMAIL="$2"; shift 2;; *) echo "Unknown option $1"; exit 1;; esac; done
say() { printf "\n\033[1;36m==> %s\033[0m\n" "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing '$1'. $2"; exit 1; }; }

say "Checking prerequisites"
need node "Install Node 22: brew install node@22  (or nvm install 22)"; [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || { echo "Node 22+ required."; exit 1; }
need docker "Install Docker Desktop or OrbStack, start it, then re-run."; docker info >/dev/null 2>&1 || { echo "Docker is not running. Start Docker Desktop/OrbStack and re-run."; exit 1; }
need git "xcode-select --install"; need curl ""

say "Generating secrets (skipped if they already exist)"
if [ ! -f .env.local ]; then node scripts/gen-env.mjs --url "$URL"; else echo "  .env.local exists — keeping it."; fi
echo "  >> BACK UP .env.local and deploy/.env (they hold the encryption key for your stored tokens/passwords)."

say "Starting the database and login service"
( cd deploy && docker compose up -d --wait db && docker compose exec -T db psql -U postgres -q < db/auth-owner.sql && docker compose up -d auth )
echo -n "  waiting for auth"; for _ in $(seq 1 60); do ( cd deploy && docker compose exec -T db psql -U postgres -tAc "select 1 from information_schema.tables where table_schema='auth' and table_name='users'" 2>/dev/null | grep -q 1 ) && break; echo -n .; sleep 3; done; echo

say "Applying the database schema"
./scripts/apply-schema.sh
( cd deploy && docker compose up -d )

if [ -n "$EMAIL" ]; then say "Creating the owner login"; node scripts/create-owner.mjs --email "$EMAIL"; else echo "  (no --email given: run  node scripts/create-owner.mjs --email you@example.com  later)"; fi

say "Building the app"
npm ci --no-audit --no-fund && npm run build

say "Installing background services (app, 10-minute sync, nightly backup)"
./scripts/install-launchd.sh
echo -n "  waiting for the app"; for _ in $(seq 1 30); do curl -fsS -m 3 http://127.0.0.1:3100/api/health >/dev/null 2>&1 && break; echo -n .; sleep 2; done; echo
curl -fsS http://127.0.0.1:3100/api/health || true; echo

cat <<MSG

✅ VaultMail is running locally: http://localhost:8080  (public URL once the tunnel is set: $URL)
Next steps (details in docs/SELF_HOSTING.md):
  1. Cloudflare tunnel: route finance hostname -> http://localhost:8080
  2. Google Cloud: add redirect URI  $URL/api/oauth/google/callback  and put GOOGLE_CLIENT_ID/SECRET in .env.local, then: launchctl kickstart -k gui/\$(id -u)/com.vaultmail.app
  3. Register the GitHub self-hosted runner (label: selfhosted) so every push to main deploys here
  4. Optional: migrate your old data with scripts/migrate-cloud-to-local.mjs
MSG
