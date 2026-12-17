begin;

create table if not exists public.salary_payouts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete restrict,
  worker_id uuid not null references public.workers(id) on delete restrict,
  period_start date not null check (period_start = date_trunc('month', period_start::timestamp)::date),
  period_end date not null check (period_end = date_trunc('month', period_end::timestamp)::date),
  payout_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  payment_mode text not null check (payment_mode in ('cash', 'upi', 'bank', 'other')),
  note text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create index if not exists idx_salary_payouts_shop_date
  on public.salary_payouts(shop_id, payout_date desc);
create index if not exists idx_salary_payouts_worker_date
  on public.salary_payouts(worker_id, payout_date desc);
create index if not exists idx_salary_payouts_worker_period
  on public.salary_payouts(worker_id, period_start, period_end);

alter table public.salary_payouts enable row level security;

revoke all on table public.salary_payouts from public, anon, authenticated;

drop policy if exists owners_select_own_salary_payouts on public.salary_payouts;
drop policy if exists owners_insert_own_salary_payouts on public.salary_payouts;
drop policy if exists owners_update_own_salary_payouts on public.salary_payouts;
drop policy if exists owners_delete_own_salary_payouts on public.salary_payouts;

create policy owners_select_own_salary_payouts on public.salary_payouts
  for select to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = salary_payouts.shop_id and s.owner_id = (select auth.uid())
    )
  );
create policy owners_insert_own_salary_payouts on public.salary_payouts
  for insert to authenticated with check (
    exists (
      select 1 from public.shops s
      where s.id = salary_payouts.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = salary_payouts.worker_id and w.shop_id = salary_payouts.shop_id
    )
  );
create policy owners_update_own_salary_payouts on public.salary_payouts
  for update to authenticated
  using (
    exists (
      select 1 from public.shops s
      where s.id = salary_payouts.shop_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.shops s
      where s.id = salary_payouts.shop_id and s.owner_id = (select auth.uid())
    )
    and exists (
      select 1 from public.workers w
      where w.id = salary_payouts.worker_id and w.shop_id = salary_payouts.shop_id
    )
  );
create policy owners_delete_own_salary_payouts on public.salary_payouts
  for delete to authenticated using (
    exists (
      select 1 from public.shops s
      where s.id = salary_payouts.shop_id and s.owner_id = (select auth.uid())
    )
  );

grant select, delete on public.salary_payouts to authenticated;
grant insert (
  shop_id, worker_id, period_start, period_end, payout_date,
  amount, payment_mode, note
) on public.salary_payouts to authenticated;
grant update (
  period_start, period_end, payout_date, amount, payment_mode, note
) on public.salary_payouts to authenticated;

notify pgrst, 'reload schema';
commit;
