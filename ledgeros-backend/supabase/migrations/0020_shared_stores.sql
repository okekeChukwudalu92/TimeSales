-- Shared business records for multi-phone use (applied to the TimeSales project)
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  data jsonb not null,
  version int not null default 1,
  updated_at timestamptz not null default now()
);
create table public.store_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade
);
alter table public.stores enable row level security;
alter table public.store_members enable row level security;
create policy "own_membership" on public.store_members for select to authenticated using (user_id = auth.uid());
create policy "member_read" on public.stores for select to authenticated
  using (exists (select 1 from public.store_members m where m.store_id = id and m.user_id = auth.uid()));
create policy "member_write" on public.stores for update to authenticated
  using (exists (select 1 from public.store_members m where m.store_id = id and m.user_id = auth.uid()));
revoke all on public.stores, public.store_members from anon, authenticated;
grant select, update on public.stores to authenticated;
grant select on public.store_members to authenticated;

create function public.create_store(p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  insert into stores(data) values (p_data) returning id into new_id;
  insert into store_members(user_id, store_id) values (auth.uid(), new_id);
end $$;

create function public.join_store(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare target uuid; mine uuid;
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  select id into target from stores
    where data->'shops' @> jsonb_build_array(jsonb_build_object('shop_code', upper(p_code)));
  if target is null then raise exception 'Invalid shop code'; end if;
  select store_id into mine from store_members where user_id = auth.uid();
  if mine is not null and mine <> target then raise exception 'This account already belongs to another business'; end if;
  insert into store_members(user_id, store_id) values (auth.uid(), target) on conflict (user_id) do nothing;
end $$;

revoke execute on function public.create_store(jsonb), public.join_store(text) from public, anon;
grant execute on function public.create_store(jsonb), public.join_store(text) to authenticated;
