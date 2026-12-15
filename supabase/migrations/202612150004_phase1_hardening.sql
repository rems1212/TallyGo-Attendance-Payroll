create extension if not exists pgcrypto;

create index if not exists idx_workers_mobile on public.workers(mobile);
create index if not exists idx_workers_mobile_active on public.workers(mobile, is_active);

create or replace function public.verify_worker_pin(
  p_mobile text,
  p_pin text
)
returns table(worker_id uuid, shop_id uuid, worker_name text, shop_name text)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  normalized_mobile text;
begin
  normalized_mobile := regexp_replace(coalesce(p_mobile, ''), '[^0-9]', '', 'g');

  if length(normalized_mobile) <> 10 or p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return;
  end if;

  return query
  select w.id, w.shop_id, w.name, s.shop_name
  from public.workers w
  join public.shops s on s.id = w.shop_id
  where w.mobile = normalized_mobile
    and w.is_active = true
    and w.pin_hash = crypt(p_pin, w.pin_hash)
  limit 1;
end;
$$;

revoke all on function public.verify_worker_pin(text, text) from public;
grant execute on function public.verify_worker_pin(text, text) to anon, authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_shops_updated_at on public.shops;
create trigger set_shops_updated_at
before update on public.shops
for each row execute function public.set_updated_at();

drop trigger if exists set_workers_updated_at on public.workers;
create trigger set_workers_updated_at
before update on public.workers
for each row execute function public.set_updated_at();
