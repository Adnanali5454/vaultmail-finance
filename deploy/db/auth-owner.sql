-- The Postgres image pre-creates these helper functions as `postgres`; GoTrue's migrations (run as supabase_auth_admin)
-- need to replace them. Without this, GoTrue crash-loops with "must be owner of function uid".
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'auth' and p.proname = 'uid') then
    alter function auth.uid() owner to supabase_auth_admin;
    alter function auth.role() owner to supabase_auth_admin;
    alter function auth.email() owner to supabase_auth_admin;
  end if;
end $$;
