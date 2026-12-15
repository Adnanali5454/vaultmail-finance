#!/usr/bin/env bash
# Fallback to GitHub Actions (launchd runs this every 2 minutes): if origin/main is not the build that is running, deploy it.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
git fetch --quiet origin main 2>/dev/null || exit 0
NEW="$(git rev-parse origin/main)"; BUILT="$(cat .next/.deployed-commit 2>/dev/null || true)"
[ "$NEW" = "$BUILT" ] && exit 0
echo "$(date '+%F %T') autodeploy: ${BUILT:-none} -> $NEW" >> "$HOME/Library/Logs/vaultmail-autodeploy.log"
./scripts/deploy.sh >> "$HOME/Library/Logs/vaultmail-autodeploy.log" 2>&1
