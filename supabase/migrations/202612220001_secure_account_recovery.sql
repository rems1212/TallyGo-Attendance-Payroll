begin;

create table if not exists public.account_recovery_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  recovery_role text not null check (recovery_role in ('owner', 'super_admin')),
  email_digest text not null unique check (email_digest ~ '^[0-9a-f]{64}$'),
  mobile_digest text check (mobile_digest ~ '^[0-9a-f]{64}$'),
  totp_secret_encrypted text,
  totp_verified_at timestamptz,
  totp_last_counter bigint not null default -1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_account_recovery_profile_mobile
  on public.account_recovery_profiles(mobile_digest)
  where mobile_digest is not null;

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
  account_digest text not null check (account_digest ~ '^[0-9a-f]{64}$'),
  user_id uuid references auth.users(id) on delete cascade,
  recovery_role text not null check (recovery_role in ('owner', 'super_admin')),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  mobile_otp_hash text check (mobile_otp_hash ~ '^[0-9a-f]{64}$'),
  mobile_otp_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.account_recovery_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_digest text not null check (account_digest ~ '^[0-9a-f]{64}$'),
  recovery_role text not null check (recovery_role in ('owner', 'super_admin')),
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

create or replace function public.account_recovery_try_attempt(
  input_account_digest text,
  input_source_digest text,
  input_outcome text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if input_account_digest !~ '^[0-9a-f]{64}$'
    or input_source_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid recovery rate-limit digest.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    least(input_account_digest, input_source_digest), 0
  ));
  perform pg_advisory_xact_lock(hashtextextended(
    greatest(input_account_digest, input_source_digest), 0
  ));

  if (
    select count(*) from public.account_recovery_attempts
    where account_digest = input_account_digest
      and attempted_at >= v_now - interval '15 minutes'
  ) >= 5 or (
    select count(*) from public.account_recovery_attempts
    where source_digest = input_source_digest
      and attempted_at >= v_now - interval '15 minutes'
  ) >= 5 then
    return false;
  end if;

  insert into public.account_recovery_attempts(account_digest, source_digest, outcome, attempted_at)
  values (input_account_digest, input_source_digest, input_outcome, v_now);
  return true;
end;
$$;

create or replace function public.account_recovery_increment_failure(input_challenge_hash text)
returns boolean
language sql
security definer
set search_path = pg_catalog, public
as $$
  with updated as (
    update public.account_recovery_challenges
    set failed_attempts = failed_attempts + 1
    where challenge_hash = input_challenge_hash
      and consumed_at is null
      and expires_at > clock_timestamp()
      and failed_attempts < 5
    returning id
  )
  select exists(select 1 from updated);
$$;

create or replace function public.account_recovery_complete_verification(
  input_challenge_hash text,
  input_token_hash text,
  input_token_expires_at timestamptz,
  input_backup_code_hash text default null,
  input_totp_counter bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  challenge_row public.account_recovery_challenges%rowtype;
  backup_code_id uuid;
begin
  select * into challenge_row
  from public.account_recovery_challenges
  where challenge_hash = input_challenge_hash
    and consumed_at is null
    and expires_at > clock_timestamp()
    and failed_attempts < 5
  for update;

  if not found or challenge_row.user_id is null then
    return null;
  end if;

  if input_backup_code_hash is not null then
    select id into backup_code_id
    from public.account_recovery_backup_codes
    where user_id = challenge_row.user_id
      and code_hash = input_backup_code_hash
      and used_at is null
    for update;

    if backup_code_id is null then
      return null;
    end if;

    update public.account_recovery_backup_codes
    set used_at = clock_timestamp()
    where id = backup_code_id and used_at is null;

    if not found then
      return null;
    end if;
  end if;

  if input_totp_counter is not null then
    update public.account_recovery_profiles
    set totp_last_counter = input_totp_counter
    where user_id = challenge_row.user_id
      and totp_verified_at is not null
      and totp_last_counter < input_totp_counter;

    if not found then
      return null;
    end if;
  end if;

  update public.account_recovery_challenges
  set consumed_at = clock_timestamp()
  where id = challenge_row.id and consumed_at is null;

  if not found then
    return null;
  end if;

  insert into public.account_recovery_tokens(
    token_hash, user_id, account_digest, recovery_role, expires_at, backup_code_used
  ) values (
    input_token_hash,
    challenge_row.user_id,
    challenge_row.account_digest,
    challenge_row.recovery_role,
    input_token_expires_at,
    input_backup_code_hash is not null
  );

  return jsonb_build_object(
    'user_id', challenge_row.user_id,
    'recovery_role', challenge_row.recovery_role,
    'backup_code_used', input_backup_code_hash is not null
  );
end;
$$;

create or replace function public.account_recovery_consume_token(input_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_row public.account_recovery_tokens%rowtype;
  token_user_id uuid;
begin
  select user_id into token_user_id
  from public.account_recovery_tokens
  where token_hash = input_token_hash;

  if not found then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(token_user_id::text, 7134901));

  select * into token_row
  from public.account_recovery_tokens
  where token_hash = input_token_hash
    and consumed_at is null
    and expires_at > clock_timestamp()
  for update;

  if not found then
    return null;
  end if;

  update public.account_recovery_tokens
  set consumed_at = clock_timestamp()
  where user_id = token_row.user_id and consumed_at is null;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'user_id', token_row.user_id,
    'account_digest', token_row.account_digest,
    'recovery_role', token_row.recovery_role,
    'backup_code_used', token_row.backup_code_used
  );
end;
$$;

create or replace function public.account_recovery_replace_backup_codes(
  input_user_id uuid,
  input_code_hashes text[]
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(array_length(input_code_hashes, 1), 0) <> 10
    or exists (
      select 1 from unnest(input_code_hashes) as codes(code_hash)
      where codes.code_hash !~ '^[0-9a-f]{64}$'
    ) then
    raise exception 'Invalid backup recovery code set.';
  end if;

  delete from public.account_recovery_backup_codes
  where user_id = input_user_id;

  insert into public.account_recovery_backup_codes(user_id, code_hash)
  select input_user_id, code_hash
  from unnest(input_code_hashes) as codes(code_hash);
end;
$$;

create or replace function public.account_recovery_revoke_sessions(input_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  revoked_count integer;
begin
  delete from auth.sessions where user_id = input_user_id;
  get diagnostics revoked_count = row_count;
  return revoked_count;
end;
$$;

revoke all on function public.account_recovery_try_attempt(text, text, text) from public, anon, authenticated;
revoke all on function public.account_recovery_increment_failure(text) from public, anon, authenticated;
revoke all on function public.account_recovery_complete_verification(text, text, timestamptz, text, bigint) from public, anon, authenticated;
revoke all on function public.account_recovery_consume_token(text) from public, anon, authenticated;
revoke all on function public.account_recovery_replace_backup_codes(uuid, text[]) from public, anon, authenticated;
revoke all on function public.account_recovery_revoke_sessions(uuid) from public, anon, authenticated;

grant execute on function public.account_recovery_try_attempt(text, text, text) to service_role;
grant execute on function public.account_recovery_increment_failure(text) to service_role;
grant execute on function public.account_recovery_complete_verification(text, text, timestamptz, text, bigint) to service_role;
grant execute on function public.account_recovery_consume_token(text) to service_role;
grant execute on function public.account_recovery_replace_backup_codes(uuid, text[]) to service_role;
grant execute on function public.account_recovery_revoke_sessions(uuid) to service_role;

commit;
