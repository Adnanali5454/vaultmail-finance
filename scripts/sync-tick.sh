#!/usr/bin/env bash
# Runs one sync of every connected inbox (launchd calls this every 10 minutes). Also sends Telegram summaries when due.
cd "$(dirname "$0")/.."
SECRET="$(grep -E '^CRON_SECRET=' .env.local | cut -d= -f2-)"
curl -fsS --max-time 120 -H "Authorization: Bearer $SECRET" http://127.0.0.1:3100/api/cron/sync >> "$HOME/Library/Logs/vaultmail-sync.log" 2>&1
echo " [$(date '+%F %T')]" >> "$HOME/Library/Logs/vaultmail-sync.log"
