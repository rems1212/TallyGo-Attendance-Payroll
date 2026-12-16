begin;

do $$
declare
  v_table text;
  v_function regprocedure;
begin
  foreach v_table in array array['shops', 'workers', 'attendance', 'advances', 'shop_holidays']
  loop
    if not exists (
      select 1
      from pg_class c
      where c.oid = to_regclass(format('public.%I', v_table))
        and c.relrowsecurity
    ) then
      raise exception 'RLS is not enabled for public.%', v_table;
    end if;
  end loop;

  if has_table_privilege('anon', 'public.shops', 'select')
    or has_table_privilege('anon', 'public.shops', 'truncate')
    or has_table_privilege('anon', 'public.workers', 'select')
    or has_table_privilege('anon', 'public.workers', 'truncate')
    or has_table_privilege('anon', 'public.attendance', 'select')
    or has_table_privilege('anon', 'public.attendance', 'truncate')
    or has_table_privilege('anon', 'public.advances', 'select')
    or has_table_privilege('anon', 'public.advances', 'truncate')
    or has_table_privilege('anon', 'public.shop_holidays', 'select')
    or has_table_privilege('anon', 'public.shop_holidays', 'truncate')
  then
    raise exception 'Anonymous table access remains granted.';
  end if;

  if has_column_privilege('authenticated', 'public.workers', 'pin_hash', 'select') then
    raise exception 'Authenticated users can read worker PIN hashes.';
  end if;

  if has_table_privilege('authenticated', 'public.workers', 'delete')
    or has_table_privilege('authenticated', 'public.shops', 'delete')
    or has_table_privilege('authenticated', 'public.attendance', 'delete')
    or has_table_privilege('authenticated', 'public.advances', 'delete')
    or has_table_privilege('authenticated', 'public.shop_holidays', 'delete')
  then
    raise exception 'An ordinary authenticated user can hard-delete records.';
  end if;

  if exists (
    select 1
    from pg_constraint c
    where c.contype = 'f'
      and c.conrelid in (
        'public.shops'::regclass,
        'public.workers'::regclass,
        'public.attendance'::regclass,
        'public.advances'::regclass,
        'public.shop_holidays'::regclass
      )
      and c.confdeltype = 'c'
  ) then
    raise exception 'A history-related foreign key still cascades on delete.';
  end if;

  if has_table_privilege('authenticated', 'public.worker_sessions', 'select')
    or has_table_privilege('authenticated', 'public.worker_login_attempts', 'select')
    or has_table_privilege('authenticated', 'public.super_admins', 'select')
  then
    raise exception 'A private authentication table is directly readable.';
  end if;

  if not exists (
    select 1
    from pg_class c
    where c.oid = 'storage.objects'::regclass
      and c.relrowsecurity
  ) then
    raise exception 'Storage object row-level security is not enabled.';
  end if;

  if exists (
    select 1
    from pg_policies p
    where p.schemaname = 'storage'
      and p.tablename = 'objects'
      and (
        p.roles && array['public', 'anon']::name[]
        or (
          p.roles && array['authenticated']::name[]
          and p.cmd in ('ALL', 'DELETE', 'UPDATE')
        )
      )
  ) then
    raise exception 'A Storage object policy exposes public access or mutation.';
  end if;

  v_function := to_regprocedure('public.authenticate_worker_pin(text,text,text,text)');
  if v_function is null
    or has_function_privilege('anon', v_function, 'execute')
    or has_function_privilege('authenticated', v_function, 'execute')
    or not has_function_privilege('service_role', v_function, 'execute')
  then
    raise exception 'Worker PIN verification is not restricted to the service role.';
  end if;

  if to_regprocedure('public.verify_worker_pin(text,text)') is not null then
    raise exception 'The legacy public worker PIN function still exists.';
  end if;

  v_function := to_regprocedure('public.ensure_owner_shop()');
  if v_function is null
    or has_function_privilege('anon', v_function, 'execute')
    or not has_function_privilege('authenticated', v_function, 'execute')
  then
    raise exception 'Owner shop provisioning function grants are incorrect.';
  end if;

  v_function := to_regprocedure('public.is_super_admin()');
  if v_function is null
    or has_function_privilege('anon', v_function, 'execute')
    or not has_function_privilege('authenticated', v_function, 'execute')
  then
    raise exception 'Super Admin authorization function grants are incorrect.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'shops'
      and policyname = 'owners_select_own_shops' and cmd = 'SELECT'
  ) then
    raise exception 'Owner shop isolation policy is missing.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workers'
      and policyname = 'owners_select_own_workers' and cmd = 'SELECT'
  ) then
    raise exception 'Owner worker isolation policy is missing.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'attendance'
      and policyname = 'owners_select_own_attendance' and cmd = 'SELECT'
  ) then
    raise exception 'Owner attendance isolation policy is missing.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'advances'
      and policyname = 'owners_select_own_advances' and cmd = 'SELECT'
  ) then
    raise exception 'Owner advance isolation policy is missing.';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'shop_holidays'
      and policyname = 'owners_select_own_holidays' and cmd = 'SELECT'
  ) then
    raise exception 'Owner holiday isolation policy is missing.';
  end if;

  if exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and policyname in ('owners_upload_own_selfies', 'owners_read_own_selfies')
      and (
        coalesce(qual, '') || coalesce(with_check, '') not like '%auth.uid()%'
        or coalesce(qual, '') || coalesce(with_check, '') not like '%shops%'
      )
  ) then
    raise exception 'A selfie Storage policy is unrestricted.';
  end if;
end;
$$;

rollback;
