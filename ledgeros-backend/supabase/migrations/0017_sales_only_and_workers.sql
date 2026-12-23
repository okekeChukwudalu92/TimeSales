-- Sales-only flow: purchases no longer carry a cost or payment channel
alter table public.purchase_lots alter column total_cost set default 0;
alter table public.purchase_lots alter column channel drop not null;

-- Workers are names that sales get credited to, not login accounts
create table public.workers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index idx_workers_shop on public.workers(shop_id);

alter table public.sales add column worker_id uuid references public.workers(id);
alter table public.sales add column worker_name text;

alter table public.workers enable row level security;

create policy "workers_read" on public.workers
  for select using (public.has_shop_access(shop_id));

create policy "workers_manage" on public.workers
  for all
  using (exists (
    select 1 from public.user_roles r join public.shops s on s.id = workers.shop_id
    where r.user_id = auth.uid() and r.role in ('Owner', 'Admin', 'Manager')
      and (r.shop_id = s.id or r.business_id = s.business_id)
  ));

grant select, insert, update on public.workers to authenticated;
