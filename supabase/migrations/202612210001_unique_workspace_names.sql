create or replace function public.normalize_shop_name(input_name text)
returns text
language sql
immutable
strict
set search_path = public, pg_temp
as $$
  select lower(btrim(regexp_replace(coalesce(input_name, ''), '\s+', ' ', 'g')))
$$;

create or replace function public.prevent_duplicate_shop_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (
    select 1
    from public.shops s
    where s.id is distinct from new.id
      and public.normalize_shop_name(s.shop_name) = public.normalize_shop_name(new.shop_name)
  ) then
    raise exception using
      errcode = '23505',
      message = 'A workspace with this name already exists. Choose a different workspace name.';
  end if;
  return new;
end;
$$;

drop trigger if exists shops_prevent_duplicate_name on public.shops;
create trigger shops_prevent_duplicate_name
before insert or update of shop_name on public.shops
for each row execute function public.prevent_duplicate_shop_name();
