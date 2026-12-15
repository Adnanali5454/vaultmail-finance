#!/usr/bin/env bash
# Applies supabase/schema.sql and every supabase/migrations/*.sql exactly once, then the local grants. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/../deploy"
psql_db() { docker compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
psql_db -qc "create table if not exists public.vm_applied_files(name text primary key, applied_at timestamptz default now());"
apply() {
  local f="$1" name; name="$(basename "$f")"
  if [ "$(psql_db -tAc "select 1 from public.vm_applied_files where name='$name'")" = "1" ]; then echo "  = $name (already applied)"; return; fi
  echo "  + $name"; psql_db -q < "$f"; psql_db -qc "insert into public.vm_applied_files(name) values ('$name');"
}
echo "Applying database schema…"
apply ../supabase/schema.sql
for f in $(ls ../supabase/migrations/*.sql 2>/dev/null | sort); do apply "$f"; done
psql_db -q < db/local-grants.sql
echo "Schema ready."
