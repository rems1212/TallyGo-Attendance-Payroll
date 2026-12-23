begin;

create table if not exists public.super_admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null check (action = 'shop_status_changed'),
  shop_id uuid references public.shops(id) on delete set null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_super_admin_audit_log_created_at
  on public.super_admin_audit_log(created_at desc);
create index if not exists idx_super_admin_audit_log_shop
  on public.super_admin_audit_log(shop_id, created_at desc);

alter table public.super_admin_audit_log enable row level security;
revoke all privileges on table public.super_admin_audit_log from public, anon, authenticated;
grant all privileges on table public.super_admin_audit_log to service_role;

create or replace function public.set_super_admin_shop_status(
  p_shop_id uuid,
  p_plan_status text,
  p_trial_ends_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  actor_id uuid := auth.uid();
  previous_status text;
  previous_trial_ends_at timestamptz;
begin
  if actor_id is null
    or not exists (
      select 1 from public.super_admins sa where sa.user_id = actor_id
    )
    or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception using errcode = '42501', message = 'Super Admin authentication required.';
  end if;

  if p_plan_status is null or p_plan_status not in ('trial', 'active', 'suspended') then
    raise exception using errcode = '22023', message = 'Invalid plan status.';
  end if;

  select s.plan_status, s.trial_ends_at
    into previous_status, previous_trial_ends_at
  from public.shops s
  where s.id = p_shop_id
  for update;

  if not found then
    return false;
  end if;

  update public.shops
  set plan_status = p_plan_status,
      trial_ends_at = p_trial_ends_at,
      updated_at = now()
  where id = p_shop_id;

  insert into public.super_admin_audit_log (
    actor_user_id,
    action,
    shop_id,
    details
  ) values (
    actor_id,
    'shop_status_changed',
    p_shop_id,
    jsonb_build_object(
      'old_status', previous_status,
      'new_status', p_plan_status,
      'old_trial_ends_at', previous_trial_ends_at,
      'new_trial_ends_at', p_trial_ends_at
    )
  );

  return true;
end;
$$;

revoke all on function public.set_super_admin_shop_status(uuid, text, timestamptz) from public, anon;
grant execute on function public.set_super_admin_shop_status(uuid, text, timestamptz) to authenticated;

create or replace function public.list_super_admin_audit(p_limit integer default 100)
returns table (
  id uuid,
  actor_user_id uuid,
  action text,
  shop_id uuid,
  shop_name text,
  details jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from public.super_admins sa where sa.user_id = auth.uid()
  ) or coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception using errcode = '42501', message = 'Super Admin authentication required.';
  end if;

  return query
  select
    entry.id,
    entry.actor_user_id,
    entry.action,
    entry.shop_id,
    shop.shop_name,
    entry.details,
    entry.created_at
  from public.super_admin_audit_log entry
  left join public.shops shop on shop.id = entry.shop_id
  order by entry.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;

revoke all on function public.list_super_admin_audit(integer) from public, anon;
grant execute on function public.list_super_admin_audit(integer) to authenticated;

commit;
