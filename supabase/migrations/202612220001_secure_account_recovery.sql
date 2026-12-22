begin;

create table if not exists public.account_recovery_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  recovery_role text not null check (recovery_role in ('owner', 'super_admin')),
  mobile_digest text check (mobile_digest ~ '^[0-9a-f]{64}$'),
  totp_secret_encrypted text,
  totp_verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.account_recovery_backup_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, code_hash)
);

create table if not exists public.account_recovery_attempts (
  id bigint generated always as identity primary key,
  account_digest text not null check (account_digest ~ '^[0-9a-f]{64}$'),
  source_digest text not null check (source_digest ~ '^[0-9a-f]{64}$'),
  outcome text not null,
  attempted_at timestamptz not null default now()
);

create table if not exists public.account_recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  challenge_hash text not null unique check (challenge_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid references auth.users(id) on delete cascade,
  recovery_role text not null check (recovery_role in ('owner', 'super_admin')),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  mobile_otp_hash text check (mobile_otp_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.account_recovery_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  backup_code_used boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.account_recovery_audit (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  recovery_role text,
  event text not null,
  source_digest text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_account_recovery_attempt_account_time
  on public.account_recovery_attempts(account_digest, attempted_at);
create index if not exists idx_account_recovery_attempt_source_time
  on public.account_recovery_attempts(source_digest, attempted_at);
create index if not exists idx_account_recovery_challenge_expiry
  on public.account_recovery_challenges(expires_at);
create index if not exists idx_account_recovery_token_expiry
  on public.account_recovery_tokens(expires_at);
create index if not exists idx_account_recovery_audit_user
  on public.account_recovery_audit(user_id, created_at);

alter table public.account_recovery_profiles enable row level security;
alter table public.account_recovery_backup_codes enable row level security;
alter table public.account_recovery_attempts enable row level security;
alter table public.account_recovery_challenges enable row level security;
alter table public.account_recovery_tokens enable row level security;
alter table public.account_recovery_audit enable row level security;

revoke all privileges on table
  public.account_recovery_profiles,
  public.account_recovery_backup_codes,
  public.account_recovery_attempts,
  public.account_recovery_challenges,
  public.account_recovery_tokens,
  public.account_recovery_audit
  from public, anon, authenticated;

grant all privileges on table
  public.account_recovery_profiles,
  public.account_recovery_backup_codes,
  public.account_recovery_attempts,
  public.account_recovery_challenges,
  public.account_recovery_tokens,
  public.account_recovery_audit
  to service_role;

grant usage, select on sequence public.account_recovery_attempts_id_seq to service_role;
grant usage, select on sequence public.account_recovery_audit_id_seq to service_role;

commit;
