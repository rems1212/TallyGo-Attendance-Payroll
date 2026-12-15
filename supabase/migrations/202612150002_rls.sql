alter table public.shops enable row level security;
alter table public.workers enable row level security;
alter table public.attendance enable row level security;
alter table public.advances enable row level security;
alter table public.shop_holidays enable row level security;

create policy "owners_select_own_shops" on public.shops
  for select to authenticated using (owner_id = auth.uid());
create policy "owners_insert_own_shops" on public.shops
  for insert to authenticated with check (owner_id = auth.uid());
create policy "owners_update_own_shops" on public.shops
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owners_delete_own_shops" on public.shops
  for delete to authenticated using (owner_id = auth.uid());

create policy "owners_manage_workers" on public.workers
  for all to authenticated using (
    exists (select 1 from public.shops s where s.id = workers.shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = workers.shop_id and s.owner_id = auth.uid())
  );

create policy "owners_manage_attendance" on public.attendance
  for all to authenticated using (
    exists (select 1 from public.shops s where s.id = attendance.shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = attendance.shop_id and s.owner_id = auth.uid())
  );

create policy "owners_manage_advances" on public.advances
  for all to authenticated using (
    exists (select 1 from public.shops s where s.id = advances.shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = advances.shop_id and s.owner_id = auth.uid())
  );

create policy "owners_manage_holidays" on public.shop_holidays
  for all to authenticated using (
    exists (select 1 from public.shops s where s.id = shop_holidays.shop_id and s.owner_id = auth.uid())
  ) with check (
    exists (select 1 from public.shops s where s.id = shop_holidays.shop_id and s.owner_id = auth.uid())
  );

create or replace function public.verify_worker_pin(
  p_mobile text,
  p_pin text
)
returns table(worker_id uuid, shop_id uuid, worker_name text, shop_name text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_mobile is null or p_pin !~ '^[0-9]{4}$' then
    return;
  end if;
  return query
  select w.id, w.shop_id, w.name, s.shop_name
  from public.workers w
  join public.shops s on s.id = w.shop_id
  where w.mobile = p_mobile
    and w.is_active = true
    and w.pin_hash = crypt(p_pin, w.pin_hash)
  limit 1;
end;
$$;

revoke all on function public.verify_worker_pin(text, text) from public;
grant execute on function public.verify_worker_pin(text, text) to anon, authenticated;
