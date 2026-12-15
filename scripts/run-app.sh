#!/usr/bin/env bash
# Starts the production Next.js server on 127.0.0.1:3100 (launchd runs this; it restarts it if it ever exits).
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
cd "$(dirname "$0")/.."
exec npm start -- -H 127.0.0.1 -p 3100
