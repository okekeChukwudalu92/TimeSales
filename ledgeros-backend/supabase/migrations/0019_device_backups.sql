-- One snapshot of the phone's data per cloud account
create table public.device_backups (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  device_id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.device_backups enable row level security;
create policy "own_backup" on public.device_backups for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.device_backups from anon;
grant select, insert, update on public.device_backups to authenticated;
