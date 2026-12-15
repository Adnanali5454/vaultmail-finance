-- Budgets (per category, per month) and a log so each smart alert is sent to Telegram only once.
create table if not exists public.budgets(
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  category text not null,
  monthly_amount numeric(14,2) not null check (monthly_amount > 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, category)
);
alter table public.budgets enable row level security;
drop policy if exists budgets_owner on public.budgets;
create policy budgets_owner on public.budgets for all to authenticated
  using (workspace_id in (select id from public.workspaces where owner_id = (select auth.uid())))
  with check (workspace_id in (select id from public.workspaces where owner_id = (select auth.uid())));
grant select, insert, update, delete on public.budgets to authenticated;

create table if not exists public.smart_alerts_sent(
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (workspace_id, key)
);
alter table public.smart_alerts_sent enable row level security; -- no policies: only the server (service role) touches it
grant all on public.smart_alerts_sent to service_role;
grant all on public.budgets to service_role;
notify pgrst, 'reload schema';
