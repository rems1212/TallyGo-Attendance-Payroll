create extension if not exists pgcrypto;

create table if not exists public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  shop_name text not null,
  business_type text not null default 'shop',
  shift_start time,
  shift_end time,
  location_mode text not null default 'fixed' check (location_mode in ('fixed', 'random')),
  shop_lat double precision,
  shop_lng double precision,
  salary_basis text not null default 'fixed30' check (salary_basis in ('fixed30', 'actual')),
  plan_status text not null default 'trial' check (plan_status in ('trial', 'active', 'suspended')),
  trial_ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null,
  mobile text not null,
  pin_hash text not null,
  monthly_salary numeric(12,2) not null default 0 check (monthly_salary >= 0),
  per_day_rate numeric(12,4) not null default 0 check (per_day_rate >= 0),
  piece_rate numeric(12,2) not null default 0 check (piece_rate >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, mobile)
);

create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  worker_id uuid not null references public.workers(id) on delete cascade,
  att_date date not null,
  check_in_time timestamptz not null default now(),
  status text not null default 'present',
  selfie_path text,
  check_in_lat double precision,
  check_in_lng double precision,
  distance_meters double precision,
  pieces_done integer not null default 0 check (pieces_done >= 0),
  overtime_amt numeric(12,2) not null default 0 check (overtime_amt >= 0),
  created_at timestamptz not null default now(),
  unique (worker_id, att_date)
);

create table if not exists public.advances (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  worker_id uuid not null references public.workers(id) on delete cascade,
  adv_date date not null,
  amount numeric(12,2) not null check (amount >= 0),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.shop_holidays (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  holiday_date date not null,
  title text not null,
  is_paid_holiday boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, holiday_date)
);

create index if not exists idx_shops_owner_id on public.shops(owner_id);
create index if not exists idx_workers_shop_id on public.workers(shop_id);
create index if not exists idx_attendance_shop_date on public.attendance(shop_id, att_date);
create index if not exists idx_attendance_worker_date on public.attendance(worker_id, att_date);
create index if not exists idx_advances_shop_worker_date on public.advances(shop_id, worker_id, adv_date);
create index if not exists idx_holidays_shop_date on public.shop_holidays(shop_id, holiday_date);
