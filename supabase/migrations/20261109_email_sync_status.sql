alter table public.email_accounts
  add column if not exists sync_state text not null default 'idle'
    check (sync_state in ('idle','fetching','extracting','complete','failed')),
  add column if not exists sync_error text,
  add column if not exists sync_started_at timestamptz,
  add column if not exists sync_message_count integer not null default 0,
  add column if not exists sync_transaction_count integer not null default 0;
