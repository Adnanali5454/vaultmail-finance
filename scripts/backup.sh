#!/usr/bin/env bash
# Daily compressed database backup to ~/VaultMailBackups (keeps 30 days). Restore: see docs/SELF_HOSTING.md.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
dir="$HOME/VaultMailBackups"; mkdir -p "$dir"
cd "$(dirname "$0")/../deploy"
docker compose exec -T db pg_dump -U postgres -d postgres -Fc --schema=public --schema=auth > "$dir/vaultmail-$(date +%F-%H%M).dump"
find "$dir" -name 'vaultmail-*.dump' -mtime +30 -delete
echo "Backup saved in $dir"
