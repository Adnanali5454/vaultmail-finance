#!/usr/bin/env bash
# Installs five per-user launchd services: the web app (always on), the 10-minute sync, and the nightly backup.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; AGENTS="$HOME/Library/LaunchAgents"; mkdir -p "$AGENTS" "$HOME/Library/Logs"
for name in app sync backup watchdog autodeploy; do
  out="$AGENTS/com.vaultmail.$name.plist"
  sed "s#__ROOT__#$ROOT#g; s#__HOME__#$HOME#g" "$ROOT/deploy/launchd/com.vaultmail.$name.plist.template" > "$out"
  launchctl bootout "gui/$(id -u)/com.vaultmail.$name" 2>/dev/null || true; sleep 2
  launchctl bootstrap "gui/$(id -u)" "$out"
  echo "  started com.vaultmail.$name"
done
