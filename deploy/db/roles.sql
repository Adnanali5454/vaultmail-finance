-- NOTE: change to your own passwords for production environments
\set pgpass `echo "$POSTGRES_PASSWORD"`

ALTER USER authenticator WITH PASSWORD :'pgpass';
SELECT format('ALTER USER %I WITH PASSWORD %L', rolname, :'pgpass') FROM pg_roles WHERE rolname = 'pgbouncer' \gexec
ALTER USER supabase_auth_admin WITH PASSWORD :'pgpass';
SELECT format('ALTER USER %I WITH PASSWORD %L', rolname, :'pgpass') FROM pg_roles WHERE rolname = 'supabase_functions_admin' \gexec
SELECT format('ALTER USER %I WITH PASSWORD %L', rolname, :'pgpass') FROM pg_roles WHERE rolname = 'supabase_storage_admin' \gexec
