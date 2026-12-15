#!/usr/bin/env bash
# Zero-surprise deploy, run on your Mac by the GitHub Actions self-hosted runner on every push to main
# (or by hand: ./scripts/deploy.sh). Pulls main, tests, builds aside, applies DB migrations, swaps, restarts, health-checks,
# and rolls back to the previous build automatically if the new one is unhealthy.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"; cd "$APP_DIR"
LABEL="gui/$(id -u)/com.vaultmail.app"
# One deploy at a time (runner, poller and manual runs all use this script). A dead holder's lock is taken over.
LOCK="$HOME/.vaultmail-deploy.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if kill -0 "$(cat "$LOCK/pid" 2>/dev/null)" 2>/dev/null; then echo "Another deploy is running — skipping."; exit 0; fi
  rm -rf "$LOCK"; mkdir "$LOCK"
fi
echo $$ > "$LOCK/pid"; trap 'rm -rf "$LOCK"' EXIT
health() { for _ in $(seq 1 30); do curl -fsS -m 5 http://127.0.0.1:3100/api/health >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

echo "==> Fetching origin/main"
git fetch --quiet origin main
PREV="$(git rev-parse HEAD)"; NEW="$(git rev-parse origin/main)"
BUILT="$(cat .next/.deployed-commit 2>/dev/null || true)"  # the commit the running build came from (HEAD can already equal origin/main after a local commit)
if [ "$BUILT" = "$NEW" ] && [ "${FORCE:-0}" != "1" ] && [ -d .next ]; then echo "Already at $NEW. (FORCE=1 to redeploy)"; exit 0; fi
git reset --hard "$NEW"

echo "==> Installing, testing, building ($PREV -> $NEW)"
npm ci --no-audit --no-fund
npx tsc --noEmit
npm test --silent
rm -rf .next-build; NEXT_DIST_DIR=.next-build npm run build

echo "==> Database migrations"
./scripts/apply-schema.sh

echo "==> Swapping in the new build"
rm -rf .next-prev; [ -d .next ] && mv .next .next-prev; mv .next-build .next
launchctl kickstart -k "$LABEL" 2>/dev/null || ./scripts/install-launchd.sh

if health; then echo "$NEW" > .next/.deployed-commit; echo "==> Healthy. Deployed $NEW"; rm -rf .next-prev; exit 0; fi
echo "!! New build is unhealthy — rolling back to $PREV" >&2
rm -rf .next; mv .next-prev .next; git reset --hard "$PREV"; launchctl kickstart -k "$LABEL"
health && echo "Rolled back to $PREV." >&2
exit 1
