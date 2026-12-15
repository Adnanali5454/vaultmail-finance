-- Per-workspace settings: Telegram delivery of alerts and the daily summary.
create table if not exists public.user_settings(
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  telegram_bot_token_enc text,
  telegram_chat_id text,
  daily_summary boolean not null default true,
  summary_hour smallint not null default 21 check (summary_hour between 0 and 23),
  instant_alerts boolean not null default true,
  last_summary_on date,
  anthropic_key_enc text,
  ai_model text,
  statement_passwords_enc text,
  extra_senders text,
  updated_at timestamptz not null default now()
);
alter table public.user_settings enable row level security;
drop policy if exists user_settings_owner on public.user_settings;
create policy user_settings_owner on public.user_settings for all to authenticated
  using (workspace_id in (select id from public.workspaces where owner_id = (select auth.uid())))
  with check (workspace_id in (select id from public.workspaces where owner_id = (select auth.uid())));
grant select, insert, update, delete on public.user_settings to authenticated;
-- If the table already existed from an earlier run, add the Claude API columns.
alter table public.user_settings add column if not exists anthropic_key_enc text;
alter table public.user_settings add column if not exists ai_model text;
alter table public.user_settings add column if not exists statement_passwords_enc text;
alter table public.user_settings add column if not exists extra_senders text;
