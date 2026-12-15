#!/usr/bin/env bash
# Self-healing watchdog (launchd runs this every 60s and at login). Restarts whatever is down:
# Docker Desktop -> backend containers -> app -> Cloudflare tunnel. Logs only when it acts or fails.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; LOG="$HOME/Library/Logs/vaultmail-watchdog.log"; STATE="$HOME/.vaultmail-watchdog-fails"
UID_=$(id -u); PUBLIC="${PUBLIC_URL:-https://finance.example.com}"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
[ -f "$LOG" ] && [ "$(stat -f%z "$LOG")" -gt 1000000 ] && tail -n 200 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"

# 1. Docker engine
if ! docker info >/dev/null 2>&1; then
  log "docker down -> starting Docker Desktop"; open -ga Docker
  for _ in $(seq 1 40); do docker info >/dev/null 2>&1 && break; sleep 3; done
  docker info >/dev/null 2>&1 || { log "docker still down"; exit 1; }
fi
# 2. Backend containers (db/auth/rest/gateway)
if ! curl -fsS -m 5 -o /dev/null http://127.0.0.1:8080/auth/v1/health 2>/dev/null; then
  log "gateway/auth unhealthy -> docker compose up -d"; ( cd "$ROOT/deploy" && docker compose up -d >> "$LOG" 2>&1 ); sleep 15
fi
# 3. App
if ! curl -fsS -m 8 http://127.0.0.1:3100/api/health >/dev/null 2>&1; then
  log "app unhealthy -> kickstart com.vaultmail.app"
  launchctl print "gui/$UID_/com.vaultmail.app" >/dev/null 2>&1 || launchctl bootstrap "gui/$UID_" "$HOME/Library/LaunchAgents/com.vaultmail.app.plist"
  launchctl kickstart -k "gui/$UID_/com.vaultmail.app"
fi
# 4. Tunnel: if the public URL fails 3 checks in a row while local is fine, restart cloudflared
code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$PUBLIC/login")
if [ "$code" = "200" ] || [ "$code" = "307" ] || [ "$code" = "302" ]; then echo 0 > "$STATE"; else
  n=$(( $(cat "$STATE" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STATE"; log "public check failed ($code) x$n"
  if [ "$n" -ge 3 ]; then
    log "restarting cloudflared"; launchctl kickstart -k "gui/$UID_/com.vaultmail.cloudflared"; echo 0 > "$STATE"
  fi
fi
